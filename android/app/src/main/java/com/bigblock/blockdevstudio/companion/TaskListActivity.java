package com.bigblock.blockdevstudio.companion;

import android.app.Activity;
import android.graphics.Insets;
import android.graphics.Typeface;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowInsets;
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

        LinearLayout content = column();
        content.setPadding(dp(20), dp(24), dp(20), dp(24));
        scroll.addView(content);

        TextView heading = label(getString(R.string.tasks_title), 30, TEXT);
        heading.setTypeface(null, Typeface.BOLD);
        if (Build.VERSION.SDK_INT >= 28) {
            heading.setAccessibilityHeading(true);
        }
        content.addView(heading);
        content.addView(label(getString(R.string.sample_notice), 16, MUTED));

        for (SampleTask task : SAMPLE_TASKS) {
            LinearLayout card = column();
            card.setBackgroundColor(CARD);
            card.setPadding(dp(16), dp(12), dp(16), dp(12));
            LinearLayout.LayoutParams layout = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
            layout.topMargin = dp(12);
            content.addView(card, layout);

            TextView title = label(getString(task.title), 18, TEXT);
            title.setTypeface(null, Typeface.BOLD);
            card.addView(title);
            card.addView(label(getString(R.string.task_details,
                getString(task.project), getString(task.status)), 15, MUTED));
        }

        setContentView(scroll);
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
