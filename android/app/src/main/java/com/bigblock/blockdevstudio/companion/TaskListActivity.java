package com.bigblock.blockdevstudio.companion;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.Dialog;
import android.content.Intent;
import android.graphics.Insets;
import android.graphics.Typeface;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.InputType;
import android.text.format.DateUtils;
import android.view.View;
import android.view.WindowInsets;
import android.widget.ArrayAdapter;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.Spinner;
import android.widget.TextView;
import android.widget.Toast;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.time.Instant;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * The studio's tasks on the paired PC. The PC decides everything: what this phone sees, whether it may act,
 * and whether an approval still belongs to what was on the screen. See "docs/Phone pairing.md".
 */
public final class TaskListActivity extends Activity {
    private int PAGE = 0xFF171923;
    private int CARD = 0xFF252938;
    private int TEXT = 0xFFF6F4EE;
    private int MUTED = 0xFFBFC6D7;
    private static final int REFRESH_MS = 15000;
    private static final int MAX_BODY = 16384;
    private static final int MAX_DRAFT = 15000; // Leaves room for the rest of a start message.
    // The PC's own names for its agents. It refuses one that is missing, switched off or not allowed in the project.
    private static final String[] AGENTS = {"claude", "codex", "gemini", "copilot", "grok"};

    private static final int TAB_HOME = 0;
    private static final int TAB_BOARD = 1;
    private static final int TAB_AGENTS = 2;
    private static final int TAB_PC = 3;
    private static final int[] TABS = {R.string.tab_home, R.string.tab_board, R.string.tab_agents, R.string.tab_pc};
    private static final String[] COLUMNS = {"later", "doing", "review", "playtest", "done"};
    private static final int FINISHED_SHOWN = 6;

    private final ExecutorService network = Executors.newSingleThreadExecutor();
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable refreshLater = this::refresh;
    private PhoneStore.Session pc;
    private JSONObject feed;
    private JSONObject studio; // The board and the agents, read only while one of those tabs is open.
    private int studioProblem;
    private JSONArray starters; // Who can start work, as the PC last said. Nothing until it was asked once.
    private int tab = TAB_HOME;
    private String project = "";
    private boolean allFinished;
    private ScrollView scroll;
    private LinearLayout tabs;
    private String shown = "";
    private String notice = "";
    private boolean loading;
    private boolean acting;
    private boolean visible;
    private LinearLayout content;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        boolean dark = (getResources().getConfiguration().uiMode & android.content.res.Configuration.UI_MODE_NIGHT_MASK) == android.content.res.Configuration.UI_MODE_NIGHT_YES;
        if (!dark) {
            setTheme(android.R.style.Theme_Material_Light_NoActionBar);
            PAGE = 0xFFF1F3F8;
            CARD = 0xFFFFFFFF;
            TEXT = 0xFF171923;
            MUTED = 0xFF455065;
        }
        super.onCreate(savedInstanceState);
        scroll = page();
        content = (LinearLayout) scroll.getChildAt(0);
        tabs = new LinearLayout(this);
        tabs.setBackgroundColor(CARD);
        LinearLayout root = column();
        root.setBackgroundColor(PAGE);
        root.addView(scroll, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1));
        root.addView(tabs, new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));
        keepClear(root);
        setContentView(root);
        project = getPreferences(MODE_PRIVATE).getString("project", "");
        try {
            pc = PhoneStore.load(this);
        } catch (Exception e) {
            // Android's key store can fail for a moment, for example just after a restart. Such a pairing is kept.
            notice = getString(PhoneStore.paired(this) ? R.string.pairing_later : R.string.pairing_unreadable);
        }
        if (pc != null) notifications();
        draw();
        boolean again = savedInstanceState != null
            || (getIntent().getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0;
        if (!again) {
            openLink(getIntent());
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        openLink(intent);
    }

    @Override
    protected void onResume() {
        super.onResume();
        visible = true;
        refresh();
    }

    @Override
    protected void onPause() {
        visible = false;
        handler.removeCallbacks(refreshLater);
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        network.shutdown();
        super.onDestroy();
    }

    // ---- Pairing

    private void openLink(Intent intent) {
        if (!Intent.ACTION_VIEW.equals(intent.getAction())) {
            return;
        }
        String link = intent.getDataString();
        intent.setData(null);
        intent.setAction(Intent.ACTION_MAIN);
        setIntent(intent);
        confirmPairing(PairingLink.read(link));
    }

    // Any app or web page can open a pairing link, so the person compares it with the PC first.
    private void confirmPairing(PairingLink link) {
        if (link == null) {
            toast(R.string.link_invalid);
            return;
        }
        new AlertDialog.Builder(this)
            .setTitle(R.string.pair_question)
            .setMessage(getString(pc == null ? R.string.pair_details : R.string.pair_details_replace,
                link.address + ":" + link.port, link.pin.replaceAll("(....)(?=.)", "$1 ")))
            .setNegativeButton(R.string.cancel, null)
            .setPositiveButton(R.string.pair, (dialog, which) -> pair(link))
            .show();
    }

    private void typePairing() {
        LinearLayout form = form();
        EditText address = input(form, R.string.field_address, false);
        EditText pin = input(form, R.string.field_fingerprint, false);
        EditText code = input(form, R.string.field_code, false);
        new AlertDialog.Builder(this).setTitle(R.string.pair_typed).setView(scrolling(form))
            .setNegativeButton(R.string.cancel, null)
            .setPositiveButton(R.string.next, (dialog, which) ->
                confirmPairing(PairingLink.typed(text(address), text(pin), text(code))))
            .show();
    }

    private void pair(PairingLink link) {
        if (acting) {
            return;
        }
        acting = true;
        network.execute(() -> {
            PhoneStore.Session paired = null;
            int message;
            try {
                DesktopConnection.Reply reply = DesktopConnection.send(
                    link.address, link.port, link.pin, "POST", "/v1/pair", link.code, null);
                String key = reply.status == 201 ? new JSONObject(reply.body).getString("key") : "";
                if (key.matches("[A-Za-z0-9_-]{43}")) {
                    paired = new PhoneStore.Session(link.address, link.port, link.pin, key);
                    PhoneStore.save(this, paired);
                    message = R.string.paired;
                } else {
                    message = reply.status == 503 ? R.string.pc_paused : R.string.pair_refused;
                }
            } catch (DesktopConnection.WrongDesktop e) {
                message = R.string.wrong_pc;
            } catch (Exception e) {
                paired = null;
                message = R.string.pair_failed;
            }
            PhoneStore.Session result = paired;
            int said = message;
            onScreen(() -> {
                acting = false;
                toast(said);
                if (result != null) {
                    use(result);
                } else {
                    refresh();
                }
            });
        });
    }

    private void use(PhoneStore.Session pairing) {
        pc = pairing;
        notifications();
        tab = TAB_HOME;
        feed = null;
        studio = null;
        starters = null;
        shown = "";
        notice = "";
        draw();
        refresh();
    }

    private void changeAddress() {
        LinearLayout form = form();
        EditText address = input(form, R.string.field_address, false);
        String current = "https://" + pc.address + ":" + pc.port;
        address.setText(current);
        new AlertDialog.Builder(this).setTitle(R.string.change_address).setView(form)
            .setNegativeButton(R.string.cancel, null)
            .setPositiveButton(R.string.save, (dialog, which) -> {
                String[] place = PairingLink.endpoint(text(address));
                if (place == null) {
                    toast(R.string.link_invalid);
                    return;
                }
                // The fingerprint and key stay, so only the same PC can answer at the new address.
                PhoneStore.Session moved =
                    new PhoneStore.Session(place[0], Integer.parseInt(place[1]), pc.pin, pc.key);
                try {
                    PhoneStore.save(this, moved);
                    use(moved);
                } catch (Exception e) {
                    toast(R.string.save_failed);
                }
            }).show();
    }

    private void forget() {
        new AlertDialog.Builder(this).setTitle(R.string.forget_question).setMessage(R.string.forget_details)
            .setNegativeButton(R.string.cancel, null)
            .setPositiveButton(R.string.forget, (dialog, which) -> {
                PhoneStore.clear(this);
                PhoneNotifications.stop(this);
                pc = null;
                tab = TAB_HOME;
                choose("");
                feed = null;
                studio = null;
                starters = null;
                shown = "";
                notice = "";
                draw();
            }).show();
    }

    // ---- Talking to the PC

    private void notifications() {
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)
                != android.content.pm.PackageManager.PERMISSION_GRANTED && !getPreferences(MODE_PRIVATE).contains("asked")) {
            getPreferences(MODE_PRIVATE).edit().putBoolean("asked", true).apply();
            requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS}, 1);
        }
        PhoneNotifications.schedule(this);
    }

    static DesktopConnection.Reply tasks(PhoneStore.Session from)
            throws IOException, GeneralSecurityException {
        return DesktopConnection.send(from.address, from.port, from.pin, "GET", "/v1/tasks", from.key, null);
    }

    private boolean needsStudio() {
        return tab == TAB_BOARD || tab == TAB_AGENTS;
    }

    private void refresh() {
        handler.removeCallbacks(refreshLater);
        if (pc == null || acting || loading || !visible) {
            return;
        }
        loading = true;
        PhoneStore.Session from = pc;
        boolean more = needsStudio() || starters == null && feed != null; // The tasks are never kept waiting for it.
        network.execute(() -> {
            JSONObject found = null;
            JSONObject extra = null;
            String body = "";
            int problem = 0;
            int extraProblem = 0;
            try {
                DesktopConnection.Reply reply = tasks(from);
                if (reply.status == 200) {
                    body = reply.body;
                    found = new JSONObject(body);
                    if (more) {
                        // The tasks that arrived are shown, whatever becomes of this second question.
                        try {
                            DesktopConnection.Reply second = DesktopConnection.send(
                                from.address, from.port, from.pin, "GET", "/v1/studio", from.key, null);
                            if (second.status == 200) {
                                extra = new JSONObject(second.body);
                                body += second.body;
                            } else {
                                extraProblem = second.status == 404 ? R.string.studio_old_pc : R.string.studio_unread;
                            }
                        } catch (DesktopConnection.WrongDesktop e) {
                            throw e;
                        } catch (IOException | JSONException e) {
                            extraProblem = R.string.studio_unread;
                        }
                    }
                } else {
                    problem = reply.status == 403 ? R.string.not_paired_any_more : R.string.pc_paused;
                }
            } catch (DesktopConnection.WrongDesktop e) {
                problem = R.string.wrong_pc;
            } catch (IOException | GeneralSecurityException | JSONException e) {
                problem = R.string.pc_unreachable;
            }
            JSONObject result = problem == 0 ? found : null;
            JSONObject board = problem == 0 ? extra : null;
            int boardProblem = extraProblem;
            String text = body;
            int said = problem;
            onScreen(() -> {
                loading = false;
                if (acting) return;
                if (from != pc) {
                    refresh();
                    return;
                }
                String now = said == 0 ? "" : getString(said);
                if (board != null) {
                    starters = board.optJSONArray("starters");
                }
                if (said == 0 && starters == null && boardProblem == R.string.studio_old_pc) {
                    starters = new JSONArray(); // Only the usual agents can be offered then.
                }
                if (!now.equals(notice) || !text.equals(shown) || boardProblem != studioProblem) {
                    notice = now;
                    shown = text;
                    if (result != null) PhoneNotifications.update(this, result);
                    feed = result; // An old list is never left up as if it were current.
                    studio = board;
                    studioProblem = boardProblem;
                    draw();
                }
                if (!more && (needsStudio() || result != null && starters == null)) {
                    refresh(); // A tab was opened meanwhile, or the agents for new tasks are not known yet.
                } else if (visible) {
                    handler.postDelayed(refreshLater, REFRESH_MS);
                }
            });
        });
    }

    /**
     * Sends one decision, once. The number comes from the PC just before, and the fingerprint inside the action
     * from what was on the screen. A lost answer is never sent again by itself: it may have been carried out.
     */
    private void act(JSONObject action, Runnable done) {
        if (pc == null || acting) {
            return;
        }
        String name = action.optString("action");
        if (PhoneDecisions.needsUnlock(name)) {
            authenticate(action, done);
        } else {
            submit(action, done);
        }
    }

    private void submit(JSONObject action, Runnable done) {
        acting = true;
        toast(R.string.sending);
        PhoneStore.Session to = pc;
        network.execute(() -> {
            int message = R.string.not_sent;
            boolean ok = false;
            try {
                DesktopConnection.Reply current = tasks(to);
                if (current.status == 200) {
                    String body = action.put("sequence", new JSONObject(current.body).getLong("nextSequence")).toString();
                    if (body.getBytes(StandardCharsets.UTF_8).length > MAX_BODY) {
                        message = R.string.too_long;
                    } else {
                        message = R.string.unconfirmed;
                        int status = DesktopConnection.send(
                            to.address, to.port, to.pin, "POST", "/v1/action", to.key, body).status;
                        ok = status == 200;
                        message = ok ? R.string.sent : refusal(status);
                    }
                } else {
                    message = current.status == 403 ? R.string.not_paired_any_more : R.string.pc_paused;
                }
            } catch (DesktopConnection.WrongDesktop e) {
                message = R.string.wrong_pc;
            } catch (IOException | GeneralSecurityException | JSONException e) {
                // The message already says how far it got.
            }
            int said = message;
            boolean sent = ok;
            onScreen(() -> {
                acting = false;
                toast(said);
                if (sent) {
                    done.run();
                }
                refresh();
            });
        });
    }

    private static int refusal(int status) {
        switch (status) {
            case 403: return R.string.refused_role;
            case 404:
            case 409: return R.string.refused_changed;
            case 429: return R.string.refused_busy;
            case 503: return R.string.unconfirmed;
            default: return R.string.refused_other;
        }
    }

    private static JSONObject action(String name, String... fields) {
        JSONObject action = new JSONObject();
        try {
            action.put("action", name);
            for (int i = 0; i < fields.length; i += 2) {
                action.put(fields[i], fields[i + 1]);
            }
        } catch (JSONException e) {
            throw new IllegalArgumentException(e);
        }
        return action;
    }

    // ---- The list

    private void draw() {
        content.removeAllViews();
        drawTabs();
        heading(content, getString(pc == null ? R.string.app_name : TABS[tab]));
        if (!notice.isEmpty()) {
            content.addView(label(notice, 16, TEXT));
        }
        if (pc == null) {
            content.addView(label(getString(R.string.unpaired_help), 16, MUTED));
            button(content, R.string.pair_typed, this::typePairing);
            return;
        }
        if (feed == null && notice.isEmpty()) {
            content.addView(label(getString(R.string.connecting), 16, MUTED));
        }
        if (tab == TAB_PC) {
            drawPc();
        } else if (feed != null && tab == TAB_HOME) {
            drawHome();
        } else if (feed != null && studio == null) {
            content.addView(label(getString(studioProblem == 0 ? R.string.studio_loading : studioProblem), 16, MUTED));
        } else if (feed != null && tab == TAB_BOARD) {
            drawBoard();
        } else if (feed != null) {
            drawAgents();
        }
    }

    private void drawTabs() {
        tabs.removeAllViews();
        tabs.setVisibility(pc == null ? View.GONE : View.VISIBLE);
        int needs = 0;
        for (JSONObject task : list(feed, "tasks")) {
            if (group(task) == PhoneDecisions.NEEDS_YOU) needs++;
        }
        for (int i = 0; i < TABS.length; i++) {
            int to = i;
            String name = getString(TABS[i]);
            Button button = new Button(this, null, android.R.attr.borderlessButtonStyle);
            button.setAllCaps(false);
            button.setMinWidth(0);
            button.setMinimumWidth(0);
            button.setText(i == TAB_HOME && needs > 0 ? getString(R.string.counted, name, needs) : name);
            button.setTextColor(i == tab ? TEXT : MUTED);
            button.setTypeface(null, i == tab ? Typeface.BOLD : Typeface.NORMAL);
            button.setSelected(i == tab);
            button.setOnClickListener(view -> show(to));
            tabs.addView(button, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1));
        }
    }

    private void show(int to) {
        tab = to;
        draw();
        scroll.scrollTo(0, 0);
        refresh();
    }

    private void drawPc() {
        content.addView(label(getString(R.string.pc_address, pc.address + ":" + pc.port), 15, MUTED));
        if (feed != null) {
            content.addView(label(getString(canAct() ? R.string.role_act : R.string.role_look,
                feed.optInt("phoneId")), 15, MUTED));
        }
        button(content, R.string.refresh, this::refresh);
        button(content, R.string.change_address, this::changeAddress);
        button(content, R.string.forget, this::forget);
    }

    private void drawHome() {
        if (canAct()) {
            button(content, R.string.new_task, () -> newTask(chosen(), "", ""));
        } else {
            content.addView(label(getString(R.string.look_only), 15, MUTED));
        }
        drawFilter();
        String only = chosen();
        List<List<JSONObject>> groups = new ArrayList<>();
        for (int i = 0; i < PhoneDecisions.GROUPS; i++) groups.add(new ArrayList<>());
        int elsewhere = 0;
        for (JSONObject task : list(feed, "tasks")) {
            int group = group(task);
            if (only.isEmpty() || only.equals(value(task, "projectId"))) {
                groups.get(group).add(task);
            } else if (group == PhoneDecisions.NEEDS_YOU) {
                elsewhere++;
            }
        }
        if (elsewhere > 0) {
            button(content, getString(R.string.needs_elsewhere, elsewhere), () -> {
                choose("");
                draw();
            });
        }
        int[] names = {R.string.group_needs, R.string.group_working, R.string.group_queued, R.string.group_finished};
        boolean empty = true;
        for (int i = 0; i < names.length; i++) {
            List<JSONObject> found = groups.get(i);
            if (found.isEmpty()) continue;
            empty = false;
            groupHeading(getString(names[i]), found.size());
            boolean cut = i == PhoneDecisions.FINISHED && !allFinished && found.size() > FINISHED_SHOWN;
            for (JSONObject task : cut ? found.subList(0, FINISHED_SHOWN) : found) {
                String line = getString(R.string.task_details, or(task, "project", R.string.no_project), status(task));
                item(or(task, "title", R.string.untitled), line, () -> open(task));
            }
            if (cut) {
                button(content, R.string.show_all, () -> {
                    allFinished = true;
                    draw();
                });
            }
        }
        if (empty) content.addView(label(getString(R.string.home_empty), 16, MUTED));
    }

    private static int group(JSONObject task) {
        return PhoneDecisions.group(value(task, "status"),
            !task.isNull("question") || !list(task, "steps").isEmpty(), task.optBoolean("checkInProgress"));
    }

    // ---- One project at a time, on Home and on the board

    /** The project picked on this phone, or nothing when the PC no longer has it. */
    private String chosen() {
        for (JSONObject one : list(feed, "projects")) {
            if (!project.isEmpty() && project.equals(value(one, "id"))) return project;
        }
        return "";
    }

    private void choose(String id) {
        project = id;
        getPreferences(MODE_PRIVATE).edit().putString("project", id).apply();
    }

    private String projectName(String id) {
        for (JSONObject one : list(feed, "projects")) {
            if (id.equals(value(one, "id"))) return or(one, "name", R.string.untitled);
        }
        return getString(R.string.no_project);
    }

    private void drawFilter() {
        List<String> ids = new ArrayList<>();
        List<String> names = new ArrayList<>();
        ids.add("");
        names.add(getString(R.string.all_projects));
        for (JSONObject one : list(feed, "projects")) {
            if (value(one, "id").isEmpty()) continue;
            ids.add(value(one, "id"));
            names.add(or(one, "name", R.string.untitled));
        }
        if (ids.size() < 3) return;
        int now = Math.max(0, ids.indexOf(chosen()));
        button(content, getString(R.string.showing, names.get(now)), () -> new AlertDialog.Builder(this)
            .setTitle(R.string.field_project)
            .setSingleChoiceItems(names.toArray(new String[0]), now, (dialog, which) -> {
                choose(ids.get(which));
                dialog.dismiss();
                draw();
            }).setNegativeButton(R.string.cancel, null).show());
    }

    // ---- The board. Cards are changed on the PC. A card's work can be given to an agent from here.

    private void drawBoard() {
        drawFilter();
        String only = chosen();
        String[] names = getResources().getStringArray(R.array.board_columns);
        List<JSONObject> boards = new ArrayList<>();
        boolean empty = true;
        for (JSONObject board : list(studio, "boards")) {
            String id = value(board, "projectId");
            if (!only.isEmpty() && !only.equals(id)) continue;
            boards.add(board);
            if (!value(board, "problem").isEmpty()) {
                content.addView(label(getString(value(board, "problem").equals("unread")
                    ? R.string.board_unread : R.string.board_partial, projectName(id)), 15, TEXT));
                empty = false;
            }
        }
        for (int i = 0; i < COLUMNS.length; i++) {
            List<JSONObject> cards = new ArrayList<>();
            List<String> projects = new ArrayList<>();
            for (JSONObject board : boards) {
                for (JSONObject card : list(board, "cards")) {
                    if (!COLUMNS[i].equals(value(card, "column"))) continue;
                    cards.add(card);
                    projects.add(value(board, "projectId"));
                }
            }
            if (cards.isEmpty()) continue;
            empty = false;
            groupHeading(names[i], cards.size());
            for (int j = 0; j < cards.size(); j++) {
                JSONObject card = cards.get(j);
                String id = projects.get(j);
                item(or(card, "title", R.string.untitled), cardDetails(card, id), () -> openCard(card, id));
            }
        }
        int more = 0;
        for (JSONObject board : boards) more += board.optInt("more");
        if (more > 0) content.addView(label(getString(R.string.cards_more, more), 15, MUTED));
        if (empty) content.addView(label(getString(R.string.board_empty), 16, MUTED));
    }

    private String cardDetails(JSONObject card, String projectId) {
        List<String> parts = new ArrayList<>();
        parts.add(projectName(projectId));
        switch (value(card, "level")) {
            case "urgent": parts.add(getString(R.string.level_urgent)); break;
            case "high": parts.add(getString(R.string.level_high)); break;
            case "low": parts.add(getString(R.string.level_low)); break;
            default: break;
        }
        for (String part : new String[] {"kind", "who", "agent"}) {
            if (!value(card, part).isEmpty()) parts.add(value(card, part));
        }
        if (!value(card, "due").isEmpty()) parts.add(getString(R.string.card_due, value(card, "due")));
        if (!value(card, "stuck").isEmpty()) parts.add(getString(R.string.card_stuck, value(card, "stuck")));
        return String.join(" · ", parts);
    }

    private void openCard(JSONObject card, String projectId) {
        Dialog page = dialog();
        LinearLayout body = inside(page);
        heading(body, or(card, "title", R.string.untitled));
        body.addView(label(cardDetails(card, projectId), 15, MUTED));
        String places = places(card);
        int[] titles = {R.string.card_about, R.string.card_goal, R.string.card_places};
        String[] texts = {value(card, "about"), value(card, "goal"), places};
        for (int i = 0; i < titles.length; i++) {
            if (texts[i].isEmpty()) continue;
            LinearLayout part = card(body);
            section(part, titles[i]);
            part.addView(selectable(texts[i]));
        }
        linkedTasks(body, card.optJSONArray("tasks"));
        if (canAct() && !"done".equals(value(card, "column")) && !value(card, "id").isEmpty()) {
            button(body, R.string.card_give, () -> {
                page.dismiss();
                String whole = draft(card, places);
                String fits = PhoneDecisions.fit(whole, MAX_DRAFT);
                if (fits.length() < whole.length()) toast(R.string.card_cut);
                newTask(projectId, value(card, "id"), fits);
            });
        }
        button(body, R.string.back, page::dismiss);
        page.show();
    }

    private static String places(JSONObject card) {
        StringBuilder text = new StringBuilder();
        JSONArray items = card.optJSONArray("places");
        for (int i = 0; items != null && i < items.length(); i++) {
            text.append(i == 0 ? "- " : "\n- ").append(items.optString(i));
        }
        return text.toString();
    }

    // The same words as "Give to an agent" on the PC's board. The person reads and changes them before anything starts.
    private static String draft(JSONObject card, String places) {
        String about = value(card, "about");
        String goal = value(card, "goal");
        return value(card, "title") + (about.isEmpty() ? "" : "\n\n" + about)
            + (goal.isEmpty() ? "" : "\n\nDone when:\n" + goal)
            + (places.isEmpty() ? "" : "\n\nFiles and systems this is about:\n" + places);
    }

    private void linkedTasks(LinearLayout parent, JSONArray ids) {
        for (int i = 0; ids != null && i < ids.length(); i++) {
            for (JSONObject task : list(feed, "tasks")) {
                if (ids.optString(i).equals(value(task, "id"))) {
                    button(parent, getString(R.string.task_details,
                        or(task, "title", R.string.untitled), status(task)), () -> open(task));
                }
            }
        }
    }

    // ---- The agents. A missing reading is shown as missing, never as a full allowance.

    private void drawAgents() {
        List<JSONObject> agents = list(studio, "agents");
        if (agents.isEmpty()) content.addView(label(getString(R.string.agents_empty), 16, MUTED));
        for (JSONObject agent : agents) {
            LinearLayout card = card(content);
            title(card, or(agent, "name", R.string.untitled));
            card.addView(label(getString(agentState(agent)), 15, TEXT));
            card.addView(label(getString(agent.optBoolean("edit") ? R.string.agent_edits : R.string.agent_reads), 15, MUTED));
            List<JSONObject> limits = list(agent, "limits");
            for (JSONObject limit : limits) {
                String name = or(limit, "label", R.string.limit);
                String line = limit.isNull("left") ? getString(R.string.limit_unknown, name)
                    : getString(R.string.limit_left, name, limit.optInt("left"));
                String resets = when(value(limit, "resetsAt"));
                card.addView(label(resets.isEmpty() ? line : getString(R.string.limit_resets, line, resets), 15, MUTED));
            }
            if (limits.isEmpty()) {
                card.addView(label(getString(agent.optBoolean("local")
                    ? R.string.agent_local : R.string.agent_no_reading), 15, MUTED));
            }
            JSONArray out = agent.optJSONArray("keepOut");
            for (int i = 0; out != null && i < out.length(); i++) {
                card.addView(label(getString(R.string.agent_kept_out, projectName(out.optString(i))), 15, MUTED));
            }
            linkedTasks(card, agent.optJSONArray("work"));
        }
        content.addView(label(getString(R.string.agents_help), 15, MUTED));
    }

    private static int agentState(JSONObject agent) {
        JSONArray work = agent.optJSONArray("work");
        switch (value(agent, "state")) {
            case "out": return R.string.agent_out;
            case "paused": return R.string.agent_paused;
            case "unknown": return R.string.agent_unknown;
            default: return work != null && work.length() > 0 ? R.string.agent_working : R.string.agent_available;
        }
    }

    private String when(String time) {
        try {
            return time.isEmpty() ? "" : DateUtils.formatDateTime(this, Instant.parse(time).toEpochMilli(),
                DateUtils.FORMAT_SHOW_TIME | DateUtils.FORMAT_SHOW_WEEKDAY | DateUtils.FORMAT_ABBREV_WEEKDAY);
        } catch (DateTimeParseException e) {
            return "";
        }
    }

    private boolean canAct() {
        return feed != null && "act".equals(feed.optString("role"));
    }

    private String status(JSONObject task) {
        if (!task.isNull("question") || !list(task, "steps").isEmpty()) {
            return getString(R.string.status_waiting);
        }
        if (task.optBoolean("checkInProgress")) return getString(R.string.check_running);
        switch (value(task, "status")) {
            case "queued": return getString(R.string.status_queued);
            case "running": return getString(R.string.status_running);
            case "waiting": return getString(R.string.status_colleague);
            case "answered": return getString(R.string.status_answered);
            case "review": return getString(R.string.status_review);
            case "completed": return getString(R.string.status_completed);
            case "failed": return getString(R.string.status_failed);
            case "cancelling": return getString(R.string.status_cancelling);
            case "cancelled": return getString(R.string.status_cancelled);
            case "interrupted": return getString(R.string.status_interrupted);
            default: return getString(R.string.status_unknown);
        }
    }

    /** The form for a task. Work for a board card stays in the card's project. */
    private void newTask(String projectId, String cardId, String draft) {
        List<String> ids = new ArrayList<>();
        List<String> names = new ArrayList<>();
        for (JSONObject one : list(feed, "projects")) {
            if (!value(one, "id").isEmpty()) {
                ids.add(value(one, "id"));
                names.add(or(one, "name", R.string.untitled));
            }
        }
        if (ids.isEmpty() || !cardId.isEmpty() && !ids.contains(projectId)) {
            toast(R.string.no_projects);
            return;
        }
        LinearLayout form = form();
        if (!cardId.isEmpty()) form.addView(label(getString(R.string.card_help), 15, MUTED));
        Spinner place = choice(form, R.string.field_project, names.toArray(new String[0]));
        place.setSelection(Math.max(0, ids.indexOf(projectId)));
        place.setEnabled(cardId.isEmpty());
        List<String> agents = new ArrayList<>();
        List<String> models = new ArrayList<>();
        List<String> agentNames = new ArrayList<>();
        for (int i = 0; starters != null && i < starters.length(); i++) {
            JSONObject one = starters.optJSONObject(i);
            if (one == null || value(one, "agent").isEmpty()) continue;
            agents.add(value(one, "agent"));
            models.add(value(one, "model"));
            agentNames.add(or(one, "name", R.string.untitled));
        }
        if (agents.isEmpty()) {
            for (String one : AGENTS) {
                agents.add(one);
                models.add("");
            }
            agentNames.addAll(Arrays.asList(getResources().getStringArray(R.array.agents)));
        }
        Spinner agent = choice(form, R.string.field_agent, agentNames.toArray(new String[0]));
        EditText words = input(form, R.string.field_task, true);
        words.setText(draft);
        CheckBox edit = new CheckBox(this);
        edit.setText(R.string.may_edit);
        form.addView(edit);
        String[] reviewers = {"claude", "codex", "copilot", "grok"};
        Spinner reviewer = choice(form, R.string.reviewer, reviewers);
        reviewer.setSelection(1);
        AlertDialog dialog = new AlertDialog.Builder(this).setTitle(R.string.new_task).setView(scrolling(form))
            .setNegativeButton(R.string.cancel, null).setPositiveButton(R.string.start, null).show();
        // The form stays open until the PC took the task, so nothing typed is lost.
        dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(view -> {
            if (text(words).trim().isEmpty()) {
                toast(R.string.write_something);
                return;
            }
            JSONObject start = action("start", "projectId", ids.get(place.getSelectedItemPosition()),
                "agent", agents.get(agent.getSelectedItemPosition()), "text", text(words));
            try {
                if (!cardId.isEmpty()) start.put("card", cardId);
                String model = models.get(agent.getSelectedItemPosition());
                if (!model.isEmpty()) start.put("model", model);
                start.put("edit", edit.isChecked());
                if (edit.isChecked()) {
                    String check = reviewers[reviewer.getSelectedItemPosition()];
                    if (check.equals(start.optString("agent"))) {
                        toast(R.string.different_agent);
                        return;
                    }
                    start.put("reviewer", check);
                }
            } catch (JSONException e) {
                throw new IllegalStateException(e);
            }
            act(start, dialog::dismiss);
        });
    }

    // ---- One task. This page does not change while it is open, so a decision is about exactly what it shows.

    private void open(JSONObject task) {
        Dialog page = dialog();
        LinearLayout body = inside(page);
        boolean canAct = canAct();
        String id = value(task, "id");
        heading(body, or(task, "title", R.string.untitled));
        body.addView(label(getString(R.string.task_details,
            or(task, "project", R.string.no_project), status(task)), 15, MUTED));
        if (!canAct) {
            body.addView(label(getString(R.string.look_only), 15, MUTED));
        }
        JSONObject question = task.optJSONObject("question");
        if (question != null) {
            showQuestion(page, card(body), id, question, canAct);
        }
        for (JSONObject step : list(task, "steps")) {
            showStep(page, card(body), id, step, canAct);
        }
        if (!value(task, "answer").isEmpty()) {
            LinearLayout card = card(body);
            section(card, R.string.answer);
            card.addView(selectable(value(task, "answer")));
        }
        if ("review".equals(value(task, "status"))) {
            loadChange(page, card(body), id, canAct);
        }
        String status = value(task, "status");
        if (canAct && (status.equals("queued") || status.equals("running")
                || status.equals("waiting") || status.equals("answered"))) {
            button(body, R.string.stop_task, () -> confirm(R.string.stop_task, R.string.stop_details,
                () -> act(action("stop", "taskId", id), page::dismiss)));
        }
        button(body, R.string.back, page::dismiss);
        page.show();
    }

    private void showQuestion(Dialog page, LinearLayout card, String id, JSONObject question, boolean canAct) {
        section(card, R.string.question);
        card.addView(selectable(value(question, "question")));
        String mark = value(question, "fingerprint");
        for (JSONObject option : list(question, "options")) {
            String name = value(option, "label");
            if (canAct && !name.isEmpty()) {
                button(card, name, () -> confirm(R.string.answer_question, name,
                    () -> act(action("answer", "taskId", id, "fingerprint", mark, "text", name), page::dismiss)));
            } else {
                card.addView(label(name, 16, TEXT));
            }
            if (!value(option, "detail").isEmpty()) {
                card.addView(label(value(option, "detail"), 15, MUTED));
            }
        }
        if (canAct) {
            button(card, R.string.write_answer, () -> write(page, R.string.write_answer,
                (words, done) -> act(action("answer", "taskId", id, "fingerprint", mark, "text", words), done)));
        }
    }

    private void showStep(Dialog page, LinearLayout card, String id, JSONObject step, boolean canAct) {
        section(card, R.string.step);
        card.addView(label(or(step, "what", R.string.untitled), 16, TEXT));
        if (!value(step, "command").isEmpty()) {
            TextView command = selectable(value(step, "command"));
            command.setTypeface(Typeface.MONOSPACE);
            card.addView(command);
        }
        if (!value(step, "target").isEmpty()) card.addView(selectable(value(step, "target")));
        for (String part : new String[] {"reason", "risk"}) {
            if (!value(step, part).isEmpty()) {
                card.addView(label(value(step, part), 15, part.equals("risk") ? TEXT : MUTED));
            }
        }
        boolean allowable = step.optBoolean("canAllow") && secure();
        if (!allowable) {
            card.addView(label(getString(R.string.step_on_pc), 15, MUTED));
        }
        if (!canAct || step.isNull("command")) return;
        String stepId = value(step, "id");
        String mark = value(step, "fingerprint");
        if (allowable) {
            button(card, R.string.allow_once, () -> act(
                action("once", "taskId", id, "stepId", stepId, "fingerprint", mark), page::dismiss));
            if (step.optBoolean("wholeTask")) {
                button(card, R.string.allow_task, () -> confirm(R.string.allow_task, R.string.allow_task_details,
                    () -> act(action("task", "taskId", id, "stepId", stepId, "fingerprint", mark), page::dismiss)));
            }
        }
        button(card, R.string.refuse, () -> write(page, R.string.refuse_reason, (words, done) -> act(
            action("deny", "taskId", id, "stepId", stepId, "fingerprint", mark, "reason", words), done)));
    }

    private void loadChange(Dialog page, LinearLayout card, String id, boolean canAct) {
        if (!id.matches("[A-Za-z0-9_-]{1,80}")) return;
        PhoneStore.Session from = pc;
        card.addView(label(getString(R.string.reading_change), 15, MUTED));
        network.execute(() -> {
            try {
                DesktopConnection.Reply reply = DesktopConnection.send(from.address, from.port, from.pin,
                    "GET", "/v1/change/" + id, from.key, null);
                if (reply.status != 200) throw new IOException();
                JSONObject response = new JSONObject(reply.body);
                JSONObject change = response.getJSONObject("change");
                onScreen(() -> {
                    if (from != pc || !page.isShowing()) return;
                    card.removeAllViews();
                    showChange(page, card, id, change, canAct, response.optBoolean("checkInProgress"));
                });
            } catch (IOException | GeneralSecurityException | JSONException e) {
                onScreen(() -> {
                    card.removeAllViews();
                    card.addView(label(getString(R.string.change_on_pc), 15, MUTED));
                });
            }
        });
    }

    private boolean secure() {
        return getSystemService(android.app.KeyguardManager.class).isDeviceSecure();
    }

    @SuppressWarnings("deprecation")
    private void authenticate(JSONObject action, Runnable done) {
        if (!secure()) {
            toast(R.string.pc_only);
            return;
        }
        PhoneStore.Session from = pc;
        acting = true;
        new android.hardware.biometrics.BiometricPrompt.Builder(this)
            .setTitle(getString(R.string.unlock)).setDeviceCredentialAllowed(true).build()
            .authenticate(new android.os.CancellationSignal(), getMainExecutor(),
                new android.hardware.biometrics.BiometricPrompt.AuthenticationCallback() {
                    @Override public void onAuthenticationSucceeded(
                            android.hardware.biometrics.BiometricPrompt.AuthenticationResult result) {
                        acting = false;
                        if (from == pc && !isDestroyed() && !isFinishing() && secure()) submit(action, done);
                    }
                    @Override public void onAuthenticationError(int code, CharSequence message) {
                        acting = false;
                        if (!isDestroyed()) refresh();
                    }
                });
    }

    private void showChange(Dialog page, LinearLayout card, String id, JSONObject change, boolean canAct, boolean checking) {
        section(card, R.string.change);
        String verdict = value(change, "verdict");
        card.addView(label(getString(checking ? R.string.check_running : verdict.equals("good") ? R.string.check_good
            : verdict.equals("fix") ? R.string.check_fix : R.string.check_none), 15, TEXT));
        String test = value(change, "test");
        card.addView(label(getString(test.equals("passed") ? R.string.test_passed
            : test.equals("failed") ? R.string.test_failed : R.string.test_none), 15, TEXT));
        card.addView(label(getString(R.string.files_help), 15, MUTED));
        for (JSONObject file : list(change, "files")) {
            TextView diff = selectable(or(file, "diff", R.string.diff_hidden));
            diff.setTypeface(Typeface.MONOSPACE);
            diff.setTextSize(13);
            diff.setVisibility(View.GONE);
            String path = or(file, "path", R.string.untitled);
            if (file.optBoolean("acts")) {
                TextView warning = label(getString(R.string.look_closely, path), 15, TEXT);
                warning.setTypeface(null, Typeface.BOLD);
                card.addView(warning);
            }
            button(card, file.optBoolean("incomplete") ? getString(R.string.file_incomplete, path) : path,
                () -> diff.setVisibility(diff.getVisibility() == View.GONE ? View.VISIBLE : View.GONE));
            card.addView(diff);
        }
        if (change.optInt("more") > 0) {
            card.addView(label(getString(R.string.files_more, change.optInt("more")), 15, TEXT));
        }
        if (checking) return;
        boolean checked = change.optBoolean("checked");
        if (!checked) {
            card.addView(label(getString(R.string.change_unchecked), 15, MUTED));
        }
        if (!canAct) {
            return;
        }
        String mark = value(change, "fingerprint");
        if (checked && !secure()) card.addView(label(getString(R.string.pc_only), 15, MUTED));
        if (checked && secure()) {
            button(card, R.string.approve, () -> confirm(R.string.approve, R.string.approve_details,
                () -> act(action("add", "taskId", id, "fingerprint", mark), page::dismiss)));
        }
        button(card, R.string.send_back, () -> write(page, R.string.send_back,
            (words, done) -> act(action("feedback", "taskId", id, "fingerprint", mark, "text", words), done)));
    }

    // ---- Small parts

    private interface Words {
        void use(String words, Runnable done);
    }

    private void write(Dialog page, int title, Words then) {
        LinearLayout form = form();
        EditText words = input(form, title, true);
        AlertDialog dialog = new AlertDialog.Builder(this).setTitle(title).setView(scrolling(form))
            .setNegativeButton(R.string.cancel, null).setPositiveButton(R.string.send, null).show();
        dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(view -> {
            if (text(words).trim().isEmpty()) {
                toast(R.string.write_something);
                return;
            }
            // Stays open until the PC took it, so nothing typed is lost.
            then.use(text(words), () -> {
                dialog.dismiss();
                page.dismiss();
            });
        });
    }

    private void confirm(int title, int details, Runnable yes) {
        confirm(title, getString(details), yes);
    }

    private void confirm(int title, String details, Runnable yes) {
        new AlertDialog.Builder(this).setTitle(title).setMessage(details)
            .setNegativeButton(R.string.cancel, null)
            .setPositiveButton(R.string.yes, (dialog, which) -> yes.run()).show();
    }

    private void onScreen(Runnable work) {
        runOnUiThread(() -> {
            if (!isFinishing() && !isDestroyed()) {
                work.run();
            }
        });
    }

    private void toast(int message) {
        Toast.makeText(this, message, Toast.LENGTH_LONG).show();
    }

    private static List<JSONObject> list(JSONObject from, String name) {
        List<JSONObject> found = new ArrayList<>();
        JSONArray items = from == null ? null : from.optJSONArray(name);
        for (int i = 0; items != null && i < items.length(); i++) {
            JSONObject item = items.optJSONObject(i);
            if (item != null) {
                found.add(item);
            }
        }
        return found;
    }

    private static String value(JSONObject from, String name) {
        return from.isNull(name) ? "" : from.optString(name);
    }

    private String or(JSONObject from, String name, int otherwise) {
        String value = value(from, name);
        return value.isEmpty() ? getString(otherwise) : value;
    }

    private static String text(EditText input) {
        return input.getText().toString();
    }

    private ScrollView page() {
        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(PAGE);
        LinearLayout inside = column();
        inside.setPadding(dp(20), dp(24), dp(20), dp(24));
        scroll.addView(inside);
        return scroll;
    }

    /** Keeps the outermost view of a window clear of the system bars and the camera. */
    private void keepClear(View outer) {
        if (Build.VERSION.SDK_INT >= 35) {
            outer.setOnApplyWindowInsetsListener((view, insets) -> {
                Insets safeArea = insets.getInsets(
                    WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                view.setPadding(safeArea.left, safeArea.top, safeArea.right, safeArea.bottom);
                return insets;
            });
        }
    }

    /** A page over the whole screen. Fill what inside() returns. */
    private Dialog dialog() {
        return new Dialog(this, PAGE == 0xFF171923
            ? android.R.style.Theme_Material_NoActionBar : android.R.style.Theme_Material_Light_NoActionBar);
    }

    private LinearLayout inside(Dialog dialog) {
        ScrollView whole = page();
        keepClear(whole);
        dialog.setContentView(whole);
        return (LinearLayout) whole.getChildAt(0);
    }

    /** One task or board card in a list. */
    private void item(String name, String details, Runnable press) {
        LinearLayout card = card(content);
        title(card, name);
        card.addView(label(details, 15, MUTED));
        card.setClickable(true);
        card.setFocusable(true);
        card.setOnClickListener(view -> press.run());
    }

    private void title(LinearLayout parent, String text) {
        TextView title = label(text, 18, TEXT);
        title.setTypeface(null, Typeface.BOLD);
        parent.addView(title);
    }

    private void groupHeading(String name, int count) {
        TextView heading = label(getString(R.string.counted, name, count), 20, TEXT);
        heading.setTypeface(null, Typeface.BOLD);
        heading.setAccessibilityHeading(true);
        heading.setPadding(0, dp(20), 0, 0);
        content.addView(heading);
    }

    private ScrollView scrolling(View inside) {
        ScrollView scroll = new ScrollView(this);
        scroll.addView(inside);
        return scroll;
    }

    private LinearLayout form() {
        LinearLayout form = column();
        form.setPadding(dp(20), dp(8), dp(20), dp(8));
        return form;
    }

    private LinearLayout card(LinearLayout parent) {
        LinearLayout card = column();
        card.setBackgroundColor(CARD);
        card.setPadding(dp(16), dp(12), dp(16), dp(12));
        LinearLayout.LayoutParams layout = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        layout.topMargin = dp(12);
        parent.addView(card, layout);
        return card;
    }

    private void heading(LinearLayout parent, String text) {
        TextView heading = label(text, 30, TEXT);
        heading.setTypeface(null, Typeface.BOLD);
        heading.setAccessibilityHeading(true);
        parent.addView(heading);
    }

    private void section(LinearLayout parent, int text) {
        TextView heading = label(getString(text), 18, TEXT);
        heading.setTypeface(null, Typeface.BOLD);
        heading.setAccessibilityHeading(true);
        parent.addView(heading);
    }

    private void button(LinearLayout parent, int text, Runnable press) {
        button(parent, getString(text), press);
    }

    private void button(LinearLayout parent, String text, Runnable press) {
        Button button = new Button(this);
        button.setAllCaps(false);
        button.setText(text);
        button.setOnClickListener(view -> press.run());
        parent.addView(button);
    }

    private EditText input(LinearLayout form, int name, boolean lines) {
        EditText input = new EditText(this);
        input.setHint(name);
        input.setInputType(InputType.TYPE_CLASS_TEXT | (lines
            ? InputType.TYPE_TEXT_FLAG_MULTI_LINE | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES
            : InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS));
        form.addView(input);
        return input;
    }

    private Spinner choice(LinearLayout form, int name, String[] items) {
        TextView title = new TextView(this);
        title.setText(name);
        form.addView(title);
        Spinner spinner = new Spinner(this);
        spinner.setContentDescription(getString(name));
        ArrayAdapter<String> adapter = new ArrayAdapter<>(this, android.R.layout.simple_spinner_item, items);
        adapter.setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item);
        spinner.setAdapter(adapter);
        form.addView(spinner);
        return spinner;
    }

    private LinearLayout column() {
        LinearLayout column = new LinearLayout(this);
        column.setOrientation(LinearLayout.VERTICAL);
        return column;
    }

    private TextView selectable(String text) {
        TextView label = label(text, 15, TEXT);
        label.setTextIsSelectable(true);
        return label;
    }

    private TextView label(String text, int size, int color) {
        TextView label = new TextView(this);
        label.setText(text);
        label.setTextSize(size);
        label.setTextColor(color);
        return label;
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }
}
