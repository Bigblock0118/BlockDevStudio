package com.bigblock.blockdevstudio.companion;

import java.net.URI;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

final class PairingLink {
    final String address;
    final int port;
    final String pin;
    final String code;

    PairingLink(String address, int port, String pin, String code) {
        this.address = address;
        this.port = port;
        this.pin = pin;
        this.code = code;
    }

    String host() {
        return address + ":" + port;
    }

    static PairingLink parse(String raw) {
        if (raw == null) throw new IllegalArgumentException("Enter a pairing link.");
        String text = raw.trim();
        if (text.length() == 0 || text.length() > 192 || !ascii(text)) {
            throw new IllegalArgumentException("That pairing link is not valid.");
        }
        URI uri;
        try {
            uri = URI.create(text);
        } catch (IllegalArgumentException e) {
            throw new IllegalArgumentException("That pairing link is not valid.");
        }
        if (!"blockdevstudio".equals(uri.getScheme()) || !"pair".equals(uri.getHost())
            || uri.getUserInfo() != null || uri.getPort() != -1 || uri.getFragment() != null
            || (uri.getPath() != null && uri.getPath().length() > 0 && !"/".equals(uri.getPath()))) {
            throw new IllegalArgumentException("That pairing link is not valid.");
        }
        Map<String, String> query = query(uri.getRawQuery());
        if (query.size() != 4 || !query.containsKey("address") || !query.containsKey("port")
            || !query.containsKey("sha256") || !query.containsKey("code")) {
            throw new IllegalArgumentException("That pairing link is not valid.");
        }
        return fields(query.get("address"), query.get("port"), query.get("sha256"), query.get("code"));
    }

    static PairingLink fields(String address, String port, String pin, String code) {
        String host = address == null ? "" : address.trim();
        String digits = port == null ? "" : port.trim();
        String fingerprint = pin == null ? "" : pin.replace(":", "").replace(" ", "").trim().toUpperCase(Locale.US);
        String once = code == null ? "" : code.trim();
        if (!privateIPv4(host)) throw new IllegalArgumentException("Use the private IPv4 address shown in Settings.");
        int number;
        try {
            number = Integer.parseInt(digits);
        } catch (NumberFormatException e) {
            throw new IllegalArgumentException("Use the port shown in Settings.");
        }
        if (number < 1 || number > 65535 || !digits.equals(Integer.toString(number))) {
            throw new IllegalArgumentException("Use the port shown in Settings.");
        }
        if (!fingerprint.matches("[0-9A-F]{64}")) {
            throw new IllegalArgumentException("Use the full SHA-256 fingerprint shown in Settings.");
        }
        if (!once.matches("[0-9a-f]{20}")) {
            throw new IllegalArgumentException("Use the 20-character pairing code shown in Settings.");
        }
        return new PairingLink(host, number, fingerprint, once);
    }

    static boolean privateIPv4(String ip) {
        String[] parts = ip.split("\\.", -1);
        if (parts.length != 4) return false;
        int[] n = new int[4];
        for (int i = 0; i < 4; i++) {
            if (!parts[i].matches("0|[1-9]\\d{0,2}")) return false;
            n[i] = Integer.parseInt(parts[i]);
            if (n[i] > 255) return false;
        }
        return n[0] == 10 || n[0] == 192 && n[1] == 168 || n[0] == 172 && n[1] >= 16 && n[1] <= 31;
    }

    private static Map<String, String> query(String raw) {
        Map<String, String> values = new HashMap<String, String>();
        if (raw == null || raw.length() == 0) return values;
        for (String part : raw.split("&", -1)) {
            int eq = part.indexOf('=');
            if (eq <= 0 || eq == part.length() - 1) throw new IllegalArgumentException("That pairing link is not valid.");
            String key = part.substring(0, eq);
            String value = part.substring(eq + 1);
            if (values.containsKey(key) || value.indexOf('%') >= 0) {
                throw new IllegalArgumentException("That pairing link is not valid.");
            }
            values.put(key, value);
        }
        return values;
    }

    private static boolean ascii(String text) {
        for (int i = 0; i < text.length(); i++) {
            char c = text.charAt(i);
            if (c < 32 || c > 126) return false;
        }
        return true;
    }
}
