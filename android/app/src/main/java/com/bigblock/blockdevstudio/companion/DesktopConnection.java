package com.bigblock.blockdevstudio.companion;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.DataInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Proxy;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.cert.CertificateException;
import java.security.cert.X509Certificate;
import java.util.Locale;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;

/**
 * One request to the paired PC. See "docs/Phone pairing.md".
 * The PC's certificate is compared with the paired fingerprint during the handshake, on every connection,
 * so a key or code is never sent to another computer. There are no redirects, proxies or retries.
 */
final class DesktopConnection {
    private static final int MAX_HEADERS = 8192;
    private static final int MAX_REPLY = 16 * 1024 * 1024;

    static final class Reply {
        final int status;
        final String body;

        Reply(int status, String body) {
            this.status = status;
            this.body = body;
        }
    }

    /** The computer that answered is not the paired one. Nothing was sent to it. */
    static final class WrongDesktop extends IOException {
        WrongDesktop(Throwable cause) {
            super("Wrong certificate", cause);
        }
    }

    private DesktopConnection() {}

    static Reply send(String address, int port, String pin, String method, String path, String secret, String json)
            throws IOException, GeneralSecurityException {
        SSLContext context = SSLContext.getInstance("TLS");
        context.init(null, new TrustManager[] {new PinnedDesktop(pin)}, null);
        try (Socket plain = new Socket(Proxy.NO_PROXY)) {
            plain.connect(new InetSocketAddress(address, port), 5000);
            plain.setSoTimeout(35000);
            try (SSLSocket socket = (SSLSocket) context.getSocketFactory().createSocket(plain, address, port, true)) {
                socket.setEnabledProtocols(new String[] {"TLSv1.3"});
                try {
                    socket.startHandshake();
                } catch (IOException e) {
                    for (Throwable cause = e; cause != null; cause = cause.getCause()) {
                        if (cause instanceof CertificateException) {
                            throw new WrongDesktop(e);
                        }
                    }
                    throw e;
                }
                byte[] body = json == null ? new byte[0] : json.getBytes(StandardCharsets.UTF_8);
                String head = method + " " + path + " HTTP/1.1\r\nHost: " + address + ":" + port
                    + "\r\nAuthorization: Bearer " + secret
                    + (json == null ? "" : "\r\nContent-Type: application/json")
                    + "\r\nContent-Length: " + body.length + "\r\nConnection: close\r\n\r\n";
                OutputStream out = socket.getOutputStream();
                out.write(head.getBytes(StandardCharsets.US_ASCII));
                out.write(body);
                out.flush();
                return read(new BufferedInputStream(socket.getInputStream()));
            }
        }
    }

    static Reply read(InputStream in) throws IOException {
        int[] left = {MAX_HEADERS};
        String first = line(in, left);
        if (!first.matches("HTTP/1\\.1 [1-5][0-9]{2}( .*)?")) {
            throw new IOException("Unexpected reply");
        }
        int status = Integer.parseInt(first.substring(9, 12));
        int length = -1;
        for (String header = line(in, left); !header.isEmpty(); header = line(in, left)) {
            String[] pair = header.split(":", 2);
            if (pair.length == 2 && pair[0].toLowerCase(Locale.ROOT).equals("content-length")) {
                try {
                    length = Integer.parseInt(pair[1].trim());
                } catch (NumberFormatException e) {
                    throw new IOException("Unexpected reply", e);
                }
            }
        }
        if (status != 200 && status != 201) {
            return new Reply(status, "");
        }
        if (length < 0 || length > MAX_REPLY) {
            throw new IOException("Unexpected reply size");
        }
        byte[] body = new byte[length];
        new DataInputStream(in).readFully(body);
        return new Reply(status, new String(body, StandardCharsets.UTF_8));
    }

    private static String line(InputStream in, int[] left) throws IOException {
        ByteArrayOutputStream text = new ByteArrayOutputStream();
        for (int b = in.read(); b != '\n'; b = in.read()) {
            if (b < 0 || --left[0] < 0) {
                throw new IOException("Incomplete reply");
            }
            if (b != '\r') {
                text.write(b);
            }
        }
        return new String(text.toByteArray(), StandardCharsets.US_ASCII);
    }

    static final class PinnedDesktop implements X509TrustManager {
        private final String pin;

        PinnedDesktop(String pin) {
            this.pin = pin;
        }

        @Override
        public void checkServerTrusted(X509Certificate[] chain, String type) throws CertificateException {
            if (chain == null || chain.length == 0) {
                throw new CertificateException("No certificate");
            }
            StringBuilder found = new StringBuilder();
            try {
                for (byte b : MessageDigest.getInstance("SHA-256").digest(chain[0].getEncoded())) {
                    found.append(String.format(Locale.ROOT, "%02X", b & 0xff));
                }
            } catch (GeneralSecurityException e) {
                throw new CertificateException(e);
            }
            if (!found.toString().equals(pin)) {
                throw new CertificateException("Not the paired PC");
            }
        }

        @Override
        public void checkClientTrusted(X509Certificate[] chain, String type) throws CertificateException {
            throw new CertificateException("Not a server");
        }

        @Override
        public X509Certificate[] getAcceptedIssuers() {
            return new X509Certificate[0];
        }
    }
}
