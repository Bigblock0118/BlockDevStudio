package com.bigblock.blockdevstudio.companion;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyPermanentlyInvalidatedException;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.BadPaddingException;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

final class PhoneStore {
    private static final String PREFS = "phone";
    private static final String ALIAS = "blockdevstudio-phone";

    static boolean paired(Context context) {
        return prefs(context).contains("wrapped");
    }

    static Session load(Context context) throws Exception {
        SharedPreferences saved = prefs(context);
        if (!saved.contains("wrapped")) return null;
        String address = saved.getString("address", "");
        int port = saved.getInt("port", 0);
        String pin = saved.getString("pin", "");
        boolean vpn = saved.getBoolean("vpn", false);
        if (!PairingLink.isEndpoint(address, String.valueOf(port), vpn) || !pin.matches("[0-9A-F]{64}")) {
            clear(context);
            throw new Exception("Saved pairing is incomplete. Pair this phone again.");
        }
        try {
            byte[] iv = Base64.decode(saved.getString("iv", ""), Base64.NO_WRAP);
            byte[] wrapped = Base64.decode(saved.getString("wrapped", ""), Base64.NO_WRAP);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, secret(), new GCMParameterSpec(128, iv));
            String key = new String(cipher.doFinal(wrapped), StandardCharsets.US_ASCII);
            if (!key.matches("[A-Za-z0-9_-]{43}")) throw new BrokenPairing();
            return new Session(address, port, pin, key, vpn);
        } catch (Exception e) {
            if (!broken(e)) throw e;
            clear(context);
            throw new Exception("Saved pairing is incomplete. Pair this phone again.");
        }
    }

    /** Whether the saved pairing itself is unusable. Any other fault may pass, so the pairing is kept for the next try. */
    static boolean broken(Exception e) {
        return e instanceof BadPaddingException || e instanceof KeyPermanentlyInvalidatedException
            || e instanceof IllegalArgumentException || e instanceof BrokenPairing;
    }

    static final class BrokenPairing extends Exception {
    }

    static void save(Context context, Session link) throws Exception {
        String key = link.key;
        if (key == null || !key.matches("[A-Za-z0-9_-]{43}")) {
            throw new Exception("The desktop did not return a phone key.");
        }
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, secret());
        byte[] wrapped = cipher.doFinal(key.getBytes(StandardCharsets.US_ASCII));
        if (!prefs(context).edit()
            .putString("address", link.address)
            .putInt("port", link.port)
            .putBoolean("vpn", link.vpn)
            .putString("pin", link.pin)
            .putString("iv", Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP))
            .putString("wrapped", Base64.encodeToString(wrapped, Base64.NO_WRAP))
            .commit()) {
            throw new Exception("Could not save the phone key.");
        }
    }

    static void clear(Context context) {
        prefs(context).edit().clear().commit();
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private static SecretKey secret() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (!store.containsAlias(ALIAS)) {
            KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
            generator.init(new KeyGenParameterSpec.Builder(ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .build());
            generator.generateKey();
        }
        return (SecretKey) store.getKey(ALIAS, null);
    }

    static final class Session {
        final String address;
        final int port;
        final String pin;
        final String key;
        final boolean vpn;

        Session(String address, int port, String pin, String key, boolean vpn) {
            this.address = address;
            this.port = port;
            this.pin = pin;
            this.key = key;
            this.vpn = vpn;
        }
    }
}
