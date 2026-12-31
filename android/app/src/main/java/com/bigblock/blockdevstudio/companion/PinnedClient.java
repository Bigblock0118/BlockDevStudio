package com.bigblock.blockdevstudio.companion;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.cert.CertificateException;
import java.security.cert.X509Certificate;
import java.util.Locale;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;

final class PinnedClient {
    private static final int LIMIT = 1024 * 1024;

    static String pair(PairingLink link) throws Exception {
        String body = request(link.address, link.port, link.pin, "POST", "/v1/pair", link.code, 201);
        String key = jsonString(body, "key");
        if (key == null || !key.matches("[A-Za-z0-9_-]{43}")) {
            throw new Exception("The desktop did not return a phone key.");
        }
        return key;
    }

    static String tasks(String address, int port, String pin, String key) throws Exception {
        return request(address, port, pin, "GET", "/v1/tasks", key, 200);
    }

    static final class Refused extends Exception {
        Refused(String reason) {
            super("Request not accepted. " + reason);
        }
    }

    static void submit(PhoneStore.Session session, TaskFeed.Control control) throws Exception {
        request(session.address, session.port, session.pin, "POST",
            "/v1/" + control.action + "/" + control.token, session.key, 200);
    }

    private static String request(String address, int port, String pin, String method, String path,
            String token, int expect) throws Exception {
        SSLContext context;
        try {
            context = SSLContext.getInstance("TLSv1.3");
        } catch (Exception e) {
            throw new Exception("Pairing needs TLS 1.3, which this Android version does not provide.");
        }
        context.init(null, new TrustManager[] { new X509TrustManager() {
            public void checkClientTrusted(X509Certificate[] chain, String authType) throws CertificateException {
                throw new CertificateException("This phone does not accept client certificates.");
            }
            public void checkServerTrusted(X509Certificate[] chain, String authType) throws CertificateException {
                pinLeaf(chain, pin);
            }
            public X509Certificate[] getAcceptedIssuers() { return new X509Certificate[0]; }
        } }, null);

        SSLSocket socket = (SSLSocket) context.getSocketFactory().createSocket();
        try {
            socket.setEnabledProtocols(new String[] { "TLSv1.3" });
            socket.connect(new InetSocketAddress(address, port), 5000);
            socket.setSoTimeout(10000);
            socket.startHandshake();
            if (!"TLSv1.3".equals(socket.getSession().getProtocol())) {
                throw new Exception("The desktop did not use TLS 1.3.");
            }
            pinLeaf(socket.getSession().getPeerCertificates(), pin);

            String host = address + ":" + port;
            String headers = method + " " + path + " HTTP/1.1\r\nHost: " + host
                + "\r\nAuthorization: Bearer " + token
                + ("GET".equals(method) ? "\r\nX-Phone-Controls: 1" : "")
                + "\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
            OutputStream out = socket.getOutputStream();
            out.write(headers.getBytes(StandardCharsets.US_ASCII));
            out.flush();

            byte[] raw = readAll(socket.getInputStream());
            int split = indexOf(raw, new byte[] {'\r', '\n', '\r', '\n'});
            if (split < 0) throw new Exception("The desktop sent an unreadable reply.");
            String head = new String(raw, 0, split, StandardCharsets.US_ASCII);
            String body = new String(raw, split + 4, raw.length - split - 4, StandardCharsets.UTF_8);
            String status = head.split("\r\n", 2)[0];
            if ("POST".equals(method) && expect == 200) {
                if (status.startsWith("HTTP/1.1 403 ")) throw new Refused("Check pairing and task controls on the desktop.");
                if (status.startsWith("HTTP/1.1 503 ")) throw new Refused("Desktop access is paused.");
                if (status.startsWith("HTTP/1.1 409 ")) {
                    String reason = jsonString(body, "reason");
                    if ("stale".equals(reason)) throw new Refused("The task changed or expired. Refresh and review it again.");
                    if ("busy".equals(reason)) throw new Refused("Agents are busy and queuing is off.");
                    if ("limit".equals(reason)) throw new Refused("Check agent settings and usage limits on the desktop.");
                    throw new Refused("Check the task on the desktop.");
                }
            }
            if (status.startsWith("HTTP/1.1 403")) {
                throw new Exception("This phone is not paired, or the pairing code expired.");
            }
            if (status.startsWith("HTTP/1.1 503")) {
                throw new Exception("Desktop access is paused. Turn Android pairing on again.");
            }
            if (!status.startsWith("HTTP/1.1 " + expect + " ")) {
                throw new Exception("The desktop refused this request.");
            }
            return body;
        } finally {
            socket.close();
        }
    }

    private static byte[] readAll(InputStream in) throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[4096];
        int n;
        while ((n = in.read(buf)) >= 0) {
            if (out.size() + n > LIMIT) throw new Exception("The desktop reply was too large.");
            out.write(buf, 0, n);
        }
        return out.toByteArray();
    }

    private static int indexOf(byte[] data, byte[] mark) {
        outer: for (int i = 0; i <= data.length - mark.length; i++) {
            for (int j = 0; j < mark.length; j++) if (data[i + j] != mark[j]) continue outer;
            return i;
        }
        return -1;
    }

    private static void pinLeaf(java.security.cert.Certificate[] chain, String pin) throws CertificateException {
        try {
            if (chain == null || chain.length == 0) throw new CertificateException("The desktop sent no certificate.");
            X509Certificate leaf = (X509Certificate) chain[0];
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(leaf.getEncoded());
            if (!MessageDigest.isEqual(hex(digest).getBytes(StandardCharsets.US_ASCII),
                pin.getBytes(StandardCharsets.US_ASCII))) {
                throw new CertificateException("The desktop fingerprint does not match. Check Settings and pair again.");
            }
        } catch (CertificateException e) {
            throw e;
        } catch (Exception e) {
            throw new CertificateException("The desktop fingerprint could not be checked.");
        }
    }

    private static String hex(byte[] bytes) {
        StringBuilder text = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) text.append(String.format(Locale.US, "%02X", b & 255));
        return text.toString();
    }

    static String jsonString(String json, String key) {
        String needle = "\"" + key + "\":\"";
        int start = json.indexOf(needle);
        if (start < 0) return null;
        start += needle.length();
        int end = json.indexOf('"', start);
        if (end < 0) return null;
        return json.substring(start, end);
    }
}
