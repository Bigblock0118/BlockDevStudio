package com.bigblock.blockdevstudio.companion;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.graphics.Insets;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowInsets;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

public final class TaskListActivity extends Activity {
    private static final int PAGE = 0xFF171923;
    private static final int CARD = 0xFF252938;
    private static final int TEXT = 0xFFF6F4EE;
    private static final int MUTED = 0xFFBFC6D7;

    private static final SampleTask[] SAMPLE_TASKS = {
        new SampleTask(R.string.task_review, R.string.project_example_tools, R.string.status_waiting),
        new SampleTask(R.string.task_build, R.string.project_example_game, R.string.status_running),
        new SampleTask(R.string.task_notes, R.string.project_example_game, R.string.status_queued),
        new SampleTask(R.string.task_assets, R.string.project_example_tools, R.string.status_completed)
    };

    private LinearLayout content;
    private TextView notice;
    private boolean busy;
    private boolean pairing;
    private boolean confirming;
    private int work;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(PAGE);
        if (Build.VERSION.SDK_INT >= 35) {
            scroll.setOnApplyWindowInsetsListener((view, insets) -> {
                Insets safeArea = insets.getInsets(
                    WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                view.setPadding(safeArea.left, safeArea.top, safeArea.right, safeArea.bottom);
                return insets;
            });
        }

        content = column();
        content.setPadding(dp(20), dp(24), dp(20), dp(24));
        scroll.addView(content);
        setContentView(scroll);
        showHome();
        openLink(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        openLink(intent);
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (PhoneStore.paired(this) && !busy && !confirming) refresh();
    }

    private void showHome() {
        content.removeAllViews();
        TextView heading = label(getString(R.string.tasks_title), 30, TEXT);
        heading.setTypeface(null, Typeface.BOLD);
        if (Build.VERSION.SDK_INT >= 28) heading.setAccessibilityHeading(true);
        content.addView(heading);
        notice = label("", 16, MUTED);
        content.addView(notice);

        if (PhoneStore.paired(this)) {
            notice.setText(getString(R.string.live_notice));
            content.addView(button(getString(R.string.refresh), this::refresh));
            content.addView(button(getString(R.string.unpair), this::unpair));
            return;
        }

        notice.setText(getString(R.string.sample_notice));
        for (SampleTask task : SAMPLE_TASKS) {
            addCard(getString(task.title), getString(task.project), getString(task.status), null);
        }
        content.addView(label(getString(R.string.pair_help), 16, MUTED));
        EditText link = field(getString(R.string.pair_link));
        EditText address = field(getString(R.string.pair_address));
        EditText port = field(getString(R.string.pair_port));
        EditText pin = field(getString(R.string.pair_pin));
        EditText code = field(getString(R.string.pair_code));
        content.addView(link);
        content.addView(address);
        content.addView(port);
        content.addView(pin);
        content.addView(code);
        content.addView(button(getString(R.string.pair), () -> {
            try {
                String pasted = link.getText().toString().trim();
                PairingLink parsed = pasted.length() > 0 ? PairingLink.parse(pasted)
                    : PairingLink.fields(address.getText().toString(), port.getText().toString(),
                        pin.getText().toString(), code.getText().toString());
                confirm(parsed);
            } catch (IllegalArgumentException e) {
                notice.setText(e.getMessage());
            }
        }));
    }

    private void openLink(Intent intent) {
        Uri data = intent == null ? null : intent.getData();
        if (data == null) return;
        intent.setData(null);
        intent.setAction(Intent.ACTION_MAIN);
        setIntent(intent);
        try {
            confirm(PairingLink.parse(data.toString()));
        } catch (IllegalArgumentException e) {
            notice.setText(e.getMessage());
        }
    }

    private void confirm(PairingLink link) {
        confirming = true;
        new AlertDialog.Builder(this)
            .setTitle(R.string.pair_confirm_title)
            .setMessage(getString(R.string.pair_confirm, link.host(), link.pin))
            .setNegativeButton(R.string.cancel, (dialog, which) -> confirming = false)
            .setOnCancelListener(dialog -> confirming = false)
            .setPositiveButton(R.string.pair, (dialog, which) -> {
                confirming = false;
                pair(link);
            })
            .show();
    }

    private void pair(PairingLink link) {
        if (pairing) {
            notice.setText(getString(R.string.pair_busy));
            return;
        }
        if (Build.VERSION.SDK_INT < 29) {
            notice.setText(getString(R.string.pair_android_10));
            return;
        }
        if (busy) {
            work++;
            busy = false;
        }
        pairing = true;
        busy = true;
        final int ticket = ++work;
        notice.setText(getString(R.string.pairing));
        new Thread(() -> {
            try {
                String key = PinnedClient.pair(link);
                try {
                    PhoneStore.save(this, link, key);
                } catch (Exception e) {
                    throw new Exception(getString(R.string.pair_save_failed));
                }
                runOnUiThread(() -> {
                    if (!alive(ticket)) return;
                    pairing = false;
                    busy = false;
                    showHome();
                    refresh();
                });
            } catch (Exception e) {
                runOnUiThread(() -> {
                    if (!alive(ticket)) return;
                    pairing = false;
                    busy = false;
                    notice.setText(message(e));
                });
            }
        }).start();
    }

    private void refresh() {
        refresh(null);
    }

    private void refresh(TaskFeed.Control control) {
        if (busy || !PhoneStore.paired(this)) return;
        busy = true;
        final int ticket = ++work;
        if (control != null) showHome();
        notice.setText(getString(R.string.loading));
        new Thread(() -> {
            try {
                PhoneStore.Session session = PhoneStore.load(this);
                if (session == null) throw new Exception(getString(R.string.pair_again));
                if (control != null) PinnedClient.submit(session, control);
                TaskFeed feed = TaskFeed.parse(PinnedClient.tasks(
                    session.address, session.port, session.pin, session.key));
                runOnUiThread(() -> {
                    if (!alive(ticket)) return;
                    busy = false;
                    showLive(feed);
                    if (control != null) notice.setText(R.string.work_accepted);
                });
            } catch (Exception e) {
                runOnUiThread(() -> {
                    if (!alive(ticket)) return;
                    busy = false;
                    if (!PhoneStore.paired(this)) {
                        showHome();
                        notice.setText(message(e));
                        return;
                    }
                    notice.setText(control == null || e instanceof PinnedClient.Refused
                        ? message(e) : getString(R.string.work_unknown));
                });
            }
        }).start();
    }

    private void showLive(TaskFeed feed) {
        if (!PhoneStore.paired(this)) {
            showHome();
            return;
        }
        showHome();
        notice.setText(getString(R.string.live_notice));
        if (feed.tasks.isEmpty()) {
            content.addView(label(getString(R.string.no_tasks), 16, MUTED));
            return;
        }
        for (TaskFeed.Row task : feed.tasks) {
            LinearLayout card = addCard(task.title == null ? getString(R.string.untitled) : task.title,
                task.project == null ? getString(R.string.no_project) : task.project,
                statusLabel(task.status),
                getString(R.string.task_times, shown(task.createdAt), shown(task.startedAt), shown(task.finishedAt)));
            if (task.control != null) {
                boolean start = "start".equals(task.control.action);
                String action = getString(start ? R.string.start_job : R.string.approve_change);
                card.addView(label(task.control.detail, 15, TEXT));
                card.addView(button(action, () -> {
                    if (busy || confirming) return;
                    confirming = true;
                    final int ticket = work;
                    new AlertDialog.Builder(this)
                        .setTitle(action)
                        .setMessage(getString(start ? R.string.confirm_job : R.string.confirm_change,
                            task.project, task.title, task.control.detail))
                        .setNegativeButton(R.string.cancel, null)
                        .setOnDismissListener(dialog -> confirming = false)
                        .setPositiveButton(action, (dialog, which) -> {
                            if (alive(ticket)) refresh(task.control);
                        }).show();
                }));
            }
        }
    }

    private void unpair() {
        work++;
        busy = false;
        pairing = false;
        confirming = false;
        PhoneStore.clear(this);
        showHome();
    }

    private boolean alive(int ticket) {
        return ticket == work && !isFinishing() && !isDestroyed();
    }

    private String shown(String value) {
        return value == null ? getString(R.string.time_none) : value;
    }

    private LinearLayout addCard(String title, String project, String status, String times) {
        LinearLayout card = column();
        card.setBackgroundColor(CARD);
        card.setPadding(dp(16), dp(12), dp(16), dp(12));
        LinearLayout.LayoutParams layout = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        layout.topMargin = dp(12);
        content.addView(card, layout);
        TextView name = label(title, 18, TEXT);
        name.setTypeface(null, Typeface.BOLD);
        card.addView(name);
        card.addView(label(getString(R.string.task_details, project, status), 15, MUTED));
        if (times != null) card.addView(label(times, 14, MUTED));
        return card;
    }

    private String statusLabel(String status) {
        if (status == null) return getString(R.string.status_unknown);
        if ("queued".equals(status)) return getString(R.string.status_queued);
        if ("running".equals(status)) return getString(R.string.status_running);
        if ("waiting".equals(status)) return getString(R.string.status_waiting);
        if ("completed".equals(status)) return getString(R.string.status_completed);
        if ("failed".equals(status)) return getString(R.string.status_failed);
        if ("review".equals(status)) return getString(R.string.status_review);
        if ("cancelled".equals(status) || "cancelling".equals(status)) return getString(R.string.status_cancelled);
        if ("interrupted".equals(status)) return getString(R.string.status_interrupted);
        if ("answered".equals(status)) return getString(R.string.status_answered);
        return status;
    }

    private String message(Exception e) {
        String text = e.getMessage();
        return text == null || text.length() == 0 ? getString(R.string.pair_failed) : text;
    }

    private EditText field(String hint) {
        EditText field = new EditText(this);
        field.setHint(hint);
        field.setTextColor(TEXT);
        field.setHintTextColor(MUTED);
        field.setSingleLine(true);
        LinearLayout.LayoutParams layout = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        layout.topMargin = dp(8);
        field.setLayoutParams(layout);
        return field;
    }

    private Button button(String text, Runnable action) {
        Button button = new Button(this);
        button.setText(text);
        button.setOnClickListener(view -> action.run());
        LinearLayout.LayoutParams layout = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        layout.topMargin = dp(8);
        button.setLayoutParams(layout);
        return button;
    }

    private LinearLayout column() {
        LinearLayout column = new LinearLayout(this);
        column.setOrientation(LinearLayout.VERTICAL);
        return column;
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

    private static final class SampleTask {
        final int title;
        final int project;
        final int status;

        SampleTask(int title, int project, int status) {
            this.title = title;
            this.project = project;
            this.status = status;
        }
    }
}
