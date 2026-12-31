package com.bigblock.blockdevstudio.companion;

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

    static boolean needsUnlock(String action) {
        return "once".equals(action) || "task".equals(action) || "add".equals(action);
    }
}
