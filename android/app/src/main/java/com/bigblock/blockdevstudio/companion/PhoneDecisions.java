package com.bigblock.blockdevstudio.companion;

import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/** One snapshot of pending items. Keep identifiers only, never project text. */
final class PhoneDecisions {
    final Set<String> pending = new HashSet<>();

    void collect(String task, String status, boolean checking, String finishedAt,
                 String question, List<String> steps) {
        if (!question.isEmpty()) pending.add(task + ":question:" + question);
        for (String step : steps) pending.add(task + ":step:" + step);
        if ("review".equals(status) && !checking) pending.add(task + ":review:" + finishedAt);
    }

    boolean needsAlert(Set<String> announced) {
        return !announced.containsAll(pending);
    }

    // The parts of Home, in the order they are shown.
    static final int NEEDS_YOU = 0;
    static final int WORKING = 1;
    static final int QUEUED = 2;
    static final int FINISHED = 3;
    static final int GROUPS = 4;

    static int group(String status, boolean asks, boolean checking) {
        if (asks || "review".equals(status) && !checking) return NEEDS_YOU;
        if (checking || Arrays.asList("running", "cancelling", "answered", "waiting").contains(status)) return WORKING;
        return "queued".equals(status) ? QUEUED : FINISHED;
    }

    /** The start of a text that still fits in a message to the PC, counted the way it is sent. */
    static String fit(String text, int bytes) {
        int used = 0;
        for (int i = 0; i < text.length(); ) {
            int point = text.codePointAt(i);
            used += point < 0x20 ? 6 : point == '"' || point == '\\' || point == '/' ? 2
                : point < 0x80 ? 1 : point < 0x800 ? 2 : point < 0x10000 ? 3 : 4;
            if (used > bytes) return text.substring(0, i);
            i += Character.charCount(point);
        }
        return text;
    }

    static boolean needsUnlock(String action) {
        return "once".equals(action) || "task".equals(action) || "add".equals(action);
    }
}
