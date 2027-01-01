package com.bigblock.blockdevstudio.companion;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.LinkProperties;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.RouteInfo;
import android.os.Build;
import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.DataInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Proxy;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.cert.CertificateException;
import java.security.cert.X509Certificate;
import java.util.Locale;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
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

    static Reply pair(Context app, PairingLink link) throws IOException, GeneralSecurityException {
        return request(app, false, link.address, link.port, link.pin, "POST", "/v1/pair", link.code, null);
    }

    static Reply send(Context app, PhoneStore.Session pc, String method, String path, String json)
            throws IOException, GeneralSecurityException {
        return request(app, pc.vpn, pc.address, pc.port, pc.pin, method, path, pc.key, json);
    }

    static boolean allowed(boolean away, boolean vpn, boolean lan, boolean routed, String path) {
        return routed && (away ? vpn && !path.equals("/v1/pair") : !vpn && lan);
    }

    static boolean routeAllowed(String target, boolean away, int prefix, boolean gateway) {
        if (PairingLink.tailscale(target)) return away && !gateway && (prefix == 10 || prefix == 32);
        return away || (!gateway && prefix > 0);
    }

    private static LinkProperties matchingLink(ConnectivityManager manager, Network network,
            InetAddress target, boolean away, String path) {
        if (network == null) return null;
        NetworkCapabilities caps = manager.getNetworkCapabilities(network);
        LinkProperties link = manager.getLinkProperties(network);
        if (caps == null || link == null) return null;
        boolean vpn = caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN);
        boolean lan = caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)
            || caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET);
        RouteInfo best = null;
        for (RouteInfo route : link.getRoutes()) {
            if (route.matches(target) && (best == null ||
                    route.getDestination().getPrefixLength() > best.getDestination().getPrefixLength())) best = route;
        }
        String host = target.getHostAddress();
        boolean routed = best != null && (Build.VERSION.SDK_INT < 33 || best.getType() == RouteInfo.RTN_UNICAST)
            && routeAllowed(host, away, best.getDestination().getPrefixLength(), best.hasGateway());
        if (!allowed(away, vpn, lan, routed, path)) return null;
        if (link.getLinkAddresses().stream().noneMatch(a ->
                PairingLink.validSource(a.getAddress().getHostAddress(), host))) return null;
        return link;
    }

    // A split tunnel can carry the PC route while mobile data remains the default.
    // Take a fresh snapshot per request and bind once. Never retry on another network.
    @SuppressWarnings("deprecation")
    static void connect(Context app, Socket socket, boolean away, String address, int port, String path)
            throws IOException {
        if (!PairingLink.isEndpoint(address, String.valueOf(port), away)) throw new IOException("Invalid PC address");
        InetAddress target = InetAddress.getByName(address);
        ConnectivityManager manager = app.getSystemService(ConnectivityManager.class);
        // At home the Wi-Fi is used even while a VPN that allows it is on. The network in use goes first.
        List<Network> candidates = new ArrayList<>();
        if (!away) candidates.add(manager.getActiveNetwork());
        candidates.addAll(Arrays.asList(manager.getAllNetworks()));
        Network network = null;
        LinkProperties link = null;
        for (Network candidate : candidates) {
            LinkProperties match = matchingLink(manager, candidate, target, away, path);
            if (match == null) continue;
            if (network != null) throw new IOException("Multiple matching VPNs");
            network = candidate;
            link = match;
            if (!away) break;
        }
        if (network == null || link == null) throw new IOException("Wrong network");
        network.bindSocket(socket);
        socket.connect(new InetSocketAddress(target, port), 5000);
        InetAddress source = socket.getLocalAddress();
        if (!PairingLink.validSource(source.getHostAddress(), address)
                || link.getLinkAddresses().stream().noneMatch(a -> source.equals(a.getAddress()))) {
            throw new IOException("Wrong source address");
        }
    }

    private static Reply request(Context app, boolean away, String address, int port, String pin,
            String method, String path, String secret, String json)
            throws IOException, GeneralSecurityException {
        SSLContext context = SSLContext.getInstance("TLS");
        context.init(null, new TrustManager[] {new PinnedDesktop(pin)}, null);
        try (Socket plain = new Socket(Proxy.NO_PROXY)) {
            connect(app, plain, away, address, port, path);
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
