package com.bigblock.blockdevstudio.companion;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.util.Collections;
import java.util.List;
import org.junit.Test;

public class PhoneDecisionsTest {
    @Test public void reviewWaitsForCheckAndAlertsOncePerRevision() {
        PhoneDecisions checking = new PhoneDecisions();
        checking.collect("a", "review", true, "first", "", List.of());
        assertFalse(checking.needsAlert(Collections.emptySet()));
        PhoneDecisions ready = new PhoneDecisions();
        ready.collect("a", "review", false, "first", "", List.of());
        assertTrue(ready.needsAlert(checking.pending));
        PhoneDecisions refreshed = new PhoneDecisions();
        refreshed.collect("a", "review", false, "first", "", List.of());
        assertFalse(refreshed.needsAlert(ready.pending));
        PhoneDecisions next = new PhoneDecisions();
        next.collect("a", "review", false, "second", "", List.of());
        assertTrue(next.needsAlert(ready.pending));
    }

    @Test public void newQuestionsAndStepsAlertEvenWithOtherItemsPending() {
        PhoneDecisions old = new PhoneDecisions();
        old.collect("a", "waiting", false, "", "q1", List.of());
        assertTrue(old.needsAlert(Collections.emptySet()));
        PhoneDecisions more = new PhoneDecisions();
        more.collect("a", "waiting", false, "", "q1", List.of());
        more.collect("b", "running", false, "", "", List.of("s1", "s2"));
        assertTrue(more.needsAlert(old.pending));
        assertFalse(old.needsAlert(more.pending));
        PhoneDecisions changed = new PhoneDecisions();
        changed.collect("a", "waiting", false, "", "q2", List.of());
        assertTrue(changed.needsAlert(more.pending));
    }

    @Test public void homePutsWhatWaitsForThePersonFirst() {
        assertEquals(PhoneDecisions.NEEDS_YOU, PhoneDecisions.group("waiting", true, false));
        assertEquals(PhoneDecisions.NEEDS_YOU, PhoneDecisions.group("running", true, false));
        assertEquals(PhoneDecisions.NEEDS_YOU, PhoneDecisions.group("review", false, false));
        assertEquals(PhoneDecisions.WORKING, PhoneDecisions.group("review", false, true));
        for (String status : List.of("running", "cancelling", "answered", "waiting"))
            assertEquals(PhoneDecisions.WORKING, PhoneDecisions.group(status, false, false));
        assertEquals(PhoneDecisions.QUEUED, PhoneDecisions.group("queued", false, false));
        for (String status : List.of("completed", "failed", "cancelled", "interrupted", ""))
            assertEquals(PhoneDecisions.FINISHED, PhoneDecisions.group(status, false, false));
    }

    @Test public void aLongCardIsCutToWhatAMessageCanHold() {
        assertEquals("Rain", PhoneDecisions.fit("Rain", 4));
        assertEquals("Rai", PhoneDecisions.fit("Rain", 3));
        assertEquals("a", PhoneDecisions.fit("a\nb", 6)); // A new line is sent as an escape.
        assertEquals("a", PhoneDecisions.fit("a\ud83c\udf27b", 4)); // Never half of a character.
    }

    @Test public void onlyCommandApprovalAndAddingChangesRequireUnlock() {
        for (String action : List.of("once", "task", "add")) assertTrue(PhoneDecisions.needsUnlock(action));
        for (String action : List.of("deny", "stop", "start", "answer", "feedback"))
            assertFalse(PhoneDecisions.needsUnlock(action));
    }
}
