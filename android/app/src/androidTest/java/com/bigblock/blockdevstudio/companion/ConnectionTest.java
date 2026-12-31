package com.bigblock.blockdevstudio.companion;

import android.app.Activity;
import android.app.Instrumentation;
import android.os.Bundle;
import java.io.IOException;
import java.net.Proxy;
import java.net.Socket;

/** Device-only route checks. Open TCP without sending a pairing code or phone key. */
public final class ConnectionTest extends Instrumentation {
    private Bundle args;

    @Override public void onCreate(Bundle arguments) {
        super.onCreate(arguments);
        args = arguments;
        start();
    }

    @Override public void onStart() {
        Bundle result = new Bundle();
        try {
            String mode = args.getString("mode", "");
            boolean home = mode.equals("home");
            boolean blocked = mode.equals("blocked");
            if (!home && !blocked && !mode.equals("away")) throw new IOException("Unknown mode");
            String[] endpoint = PairingLink.endpoint(args.getString("pc", ""), !home);
            if (endpoint == null) throw new IOException("Expected PC IPv4:port for this network");
            String host = endpoint[0];
            if (PairingLink.tailscale(host) && PairingLink.endpoint(args.getString("pc")) != null) {
                throw new IOException("Tailscale address accepted in home mode");
            }
            int port = Integer.parseInt(endpoint[1]);
            check(host, port, true, "/v1/pair", false);
            check(host, port, !home, home ? "/v1/pair" : "/v1/tasks", !blocked);
            if (home) check(host, port, false, "/v1/tasks", true);
            result.putString("stream", "PASS " + mode);
            finish(Activity.RESULT_OK, result);
        } catch (Exception e) {
            result.putString("stream", "FAIL " + e);
            finish(Activity.RESULT_CANCELED, result);
        }
    }

    private void check(String host, int port, boolean away, String path, boolean expected) throws IOException {
        try (Socket socket = new Socket(Proxy.NO_PROXY)) {
            try {
                DesktopConnection.connect(getTargetContext(), socket, away, host, port, path);
            } catch (IOException e) {
                // Refusal must happen during route selection. A timeout is not a pass.
                if (!expected && "Wrong network".equals(e.getMessage())) return;
                throw e;
            }
            if (!expected) throw new IOException("Unexpected connection for " + path);
            if (!socket.getLocalAddress().getHostAddress().equals(args.getString("source"))) {
                throw new IOException("Unexpected phone source address");
            }
        }
    }
}
