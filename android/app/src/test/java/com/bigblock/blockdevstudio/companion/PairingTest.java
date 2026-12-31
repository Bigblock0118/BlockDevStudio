package com.bigblock.blockdevstudio.companion;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertThrows;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.cert.CertificateException;
import java.security.cert.X509Certificate;
import org.junit.Test;

public final class PairingTest {
    private static final String PIN = "0123456789ABCDEF0123456789ABCDEF0123456789ABCDEF0123456789ABCDEF";
    private static final String CODE = "0123456789abcdef0123";

    private static String link(String address, String port, String pin, String code) {
        return "blockdevstudio://pair?address=" + address + "&port=" + port + "&sha256=" + pin + "&code=" + code;
    }

    @Test
    public void readsTheLinkFromThePc() {
        PairingLink link = PairingLink.read(link("192.168.1.34", "9876", PIN, CODE));
        assertNotNull(link);
        assertEquals("192.168.1.34", link.address);
        assertEquals(9876, link.port);
        assertEquals(PIN, link.pin);
        assertEquals(CODE, link.code);
    }

    @Test
    public void refusesEverythingElse() {
        for (String address : new String[] {"8.8.8.8", "127.0.0.1", "172.32.0.1", "192.168.1.256", "192.168.1", "1922168.1.1"}) {
            assertNull(address, PairingLink.read(link(address, "9876", PIN, CODE)));
        }
        for (String port : new String[] {"0", "65536", "", "-1", "080"}) {
            assertNull(port, PairingLink.read(link("10.0.0.2", port, PIN, CODE)));
        }
        assertNull(PairingLink.read(link("10.0.0.2", "9876", PIN.substring(1), CODE)));
        assertNull(PairingLink.read(link("10.0.0.2", "9876", PIN, CODE + "0")));
        assertNull(PairingLink.read(link("10.0.0.2", "9876", PIN, CODE) + "&more=1"));
        assertNull(PairingLink.read(link("10.0.0.2", "9876", PIN, CODE).replace("blockdevstudio", "https")));
        assertNull(PairingLink.read(null));
    }

    @Test
    public void takesTypedDetailsAsSettingsShowsThem() {
        String shown = PIN.replaceAll("(..)(?=.)", "$1:");
        assertNotNull(PairingLink.typed(" https://10.0.0.2:9876 ", shown, " " + CODE + " "));
        assertNull(PairingLink.typed("http://10.0.0.2:9876", shown, CODE));
        assertNull(PairingLink.typed("10.0.0.2", shown, CODE));
    }

    @Test
    public void pairingAndHomeNeedALocalRouteEvenWhenVpnReportsWifi() {
        for (String path : new String[]{"/v1/pair", "/v1/tasks", "/v1/action"}) {
            assertTrue(DesktopConnection.allowed(false, false, true, true, path));
            assertFalse(DesktopConnection.allowed(false, true, true, true, path));
            assertFalse(DesktopConnection.allowed(false, false, true, false, path));
            assertFalse(DesktopConnection.allowed(false, false, false, true, path));
        }
    }

    @Test
    public void awayNeedsVpnAndRouteAndCannotPair() {
        assertFalse(DesktopConnection.allowed(true, true, true, true, "/v1/pair"));
        for (String path : new String[]{"/v1/tasks", "/v1/studio", "/v1/change/id", "/v1/action"}) {
            assertTrue(DesktopConnection.allowed(true, true, false, true, path));
            assertTrue(DesktopConnection.allowed(true, true, true, true, path));
            assertFalse(DesktopConnection.allowed(true, false, true, true, path));
            assertFalse(DesktopConnection.allowed(true, true, true, false, path));
        }
        for (String address : new String[]{"100.64.0.1", "10.2.03.4", "localhost", "::1", "8.8.8.8"}) {
            assertNull(PairingLink.endpoint(address + ":443"));
        }
    }

    @Test
    public void refusesAMissingCertificate() {
        assertThrows(CertificateException.class,
            () -> new DesktopConnection.PinnedDesktop(PIN).checkServerTrusted(new X509Certificate[0], "ECDHE_ECDSA"));
    }

    @Test
    public void readsOnlyCompleteReplies() throws IOException {
        assertEquals("{}", reply("HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\n{}").body);
        assertEquals(403, reply("HTTP/1.1 403 Forbidden\r\n\r\n").status);
        for (String cut : new String[] {"", "HTTP/1.1 200 OK\r\nContent-Length: 3\r\n\r\n{}", "HTTP/1.1 200 OK\r\n\r\n{}", "nonsense\r\n\r\n"}) {
            assertThrows(cut, IOException.class, () -> reply(cut));
        }
    }

    private static DesktopConnection.Reply reply(String text) throws IOException {
        return DesktopConnection.read(new ByteArrayInputStream(text.getBytes(StandardCharsets.US_ASCII)));
    }
}
