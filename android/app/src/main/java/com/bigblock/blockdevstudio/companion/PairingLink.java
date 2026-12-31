package com.bigblock.blockdevstudio.companion;

import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** One strictly checked pairing link from the PC. Anything unexpected in it makes the whole link invalid. */
final class PairingLink {
    private static final Pattern LINK = Pattern.compile(
        "blockdevstudio://pair\\?address=([0-9.]{7,15})&port=([0-9]{1,5})&sha256=([0-9A-F]{64})&code=([0-9a-f]{20})");
    private static final String PART = "(25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9]?[0-9])";
    private static final Pattern HOME_ADDRESS = Pattern.compile(
        "(10\\." + PART + "|192\\.168|172\\.(1[6-9]|2[0-9]|3[01]))\\." + PART + "\\." + PART);

    private static final Pattern TAILSCALE_ADDRESS = Pattern.compile(
        "100\\.(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7])\\." + PART + "\\." + PART);

    final String address;
    final int port;
    final String pin;
    final String code;

    private PairingLink(String address, int port, String pin, String code) {
        this.address = address;
        this.port = port;
        this.pin = pin;
        this.code = code;
    }

    /** Returns null when the link is not exactly what the PC makes. */
    static PairingLink read(String link) {
        Matcher parts = LINK.matcher(link == null ? "" : link);
        if (!parts.matches() || !isEndpoint(parts.group(1), parts.group(2), false)) {
            return null;
        }
        return new PairingLink(parts.group(1), Integer.parseInt(parts.group(2)), parts.group(3), parts.group(4));
    }

    /** The same details typed in by hand, as Settings on the PC shows them. */
    static PairingLink typed(String endpoint, String fingerprint, String code) {
        String[] place = endpoint(endpoint);
        if (place == null) {
            return null;
        }
        return read("blockdevstudio://pair?address=" + place[0] + "&port=" + place[1]
            + "&sha256=" + fingerprint.replaceAll("[:\\s]", "").toUpperCase(Locale.ROOT)
            + "&code=" + code.trim().toLowerCase(Locale.ROOT));
    }

    /** Splits "https://192.168.1.34:9876" into address and port, or returns null. */
    static String[] endpoint(String typed) {
        return endpoint(typed, false);
    }

    static String[] endpoint(String typed, boolean away) {
        String[] place = typed.trim().replaceFirst("^https://", "").split(":", -1);
        return place.length == 2 && isEndpoint(place[0], place[1], away) ? place : null;
    }

    static boolean tailscale(String address) {
        return TAILSCALE_ADDRESS.matcher(address).matches();
    }

    static boolean validSource(String source, String target) {
        return !source.equals(target) && (tailscale(target) ? tailscale(source) : HOME_ADDRESS.matcher(source).matches());
    }

    static boolean isEndpoint(String address, String port, boolean away) {
        return (HOME_ADDRESS.matcher(address).matches() || (away && tailscale(address))) && port.matches("[1-9][0-9]{0,4}")
            && Integer.parseInt(port) <= 65535;
    }
}
