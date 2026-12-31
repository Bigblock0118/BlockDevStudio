package com.bigblock.blockdevstudio.companion;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

/** Android schedules background checks. The open task list checks more frequently. */
public final class PhoneNotifications extends JobService {
    private static final int ID = 41;
    private static final String CHANNEL = "attention";
    private volatile boolean stopped;

    static void schedule(Context context) {
        JobScheduler jobs = context.getSystemService(JobScheduler.class);
        JobInfo previous = jobs.getPendingJob(ID);
        if (previous == null || !previous.isPersisted()) {
            jobs.schedule(new JobInfo.Builder(ID, new ComponentName(context, PhoneNotifications.class))
                .setPersisted(true).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setPeriodic(15 * 60 * 1000L).build());
        }
    }

    static void stop(Context context) {
        context.getSystemService(JobScheduler.class).cancel(ID);
        context.getSystemService(NotificationManager.class).cancel(ID);
        context.getSharedPreferences(CHANNEL, MODE_PRIVATE).edit().clear().apply();
    }

    static synchronized void update(Context context, JSONObject feed) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (!manager.areNotificationsEnabled()) return;
        JSONArray tasks = feed.optJSONArray("tasks");
        PhoneDecisions items = new PhoneDecisions();
        for (int i = 0; tasks != null && i < tasks.length(); i++) {
            JSONObject task = tasks.optJSONObject(i);
            if (task == null) continue;
            JSONArray steps = task.optJSONArray("steps");
            List<String> ids = new ArrayList<>();
            for (int j = 0; steps != null && j < steps.length(); j++) {
                JSONObject step = steps.optJSONObject(j);
                if (step != null) ids.add(step.optString("id"));
            }
            JSONObject question = task.optJSONObject("question");
            items.collect(task.optString("id"), task.optString("status"), task.optBoolean("checkInProgress"),
                task.optString("finishedAt"), question == null ? "" : question.optString("fingerprint"), ids);
        }
        SharedPreferences saved = context.getSharedPreferences(CHANNEL, MODE_PRIVATE);
        Set<String> announced = saved.getStringSet("announced", Collections.emptySet());
        if (items.pending.isEmpty()) manager.cancel(ID);
        if (items.needsAlert(announced)) {
            String title = context.getString(R.string.attention);
            manager.createNotificationChannel(new NotificationChannel(CHANNEL, title, NotificationManager.IMPORTANCE_DEFAULT));
            PendingIntent open = PendingIntent.getActivity(context, 0, new Intent(context, TaskListActivity.class),
                PendingIntent.FLAG_IMMUTABLE);
            if (android.os.Build.VERSION.SDK_INT >= 33 && context.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)
                    != android.content.pm.PackageManager.PERMISSION_GRANTED) return;
            manager.notify(ID, new Notification.Builder(context, CHANNEL)
                .setSmallIcon(android.R.drawable.ic_dialog_info).setContentTitle(title)
                .setVisibility(Notification.VISIBILITY_SECRET).setAutoCancel(true)
                .setContentIntent(open).build());
        }
        if (!items.pending.equals(announced)) saved.edit().putStringSet("announced", items.pending).apply();
    }

    @Override public boolean onStartJob(JobParameters params) {
        stopped = false;
        new Thread(() -> {
            try {
                PhoneStore.Session pc = PhoneStore.load(this);
                if (pc == null) return;
                DesktopConnection.Reply reply = DesktopConnection.send(this, pc, "GET", "/v1/tasks", null);
                if (!stopped && reply.status == 200 && PhoneStore.paired(this)) update(this, new JSONObject(reply.body));
            } catch (Exception ignored) {
                // No desktop or no usable pairing. Wait for the next scheduled check.
            } finally {
                if (!stopped) jobFinished(params, false);
            }
        }).start();
        return true;
    }

    @Override public boolean onStopJob(JobParameters params) {
        stopped = true;
        return false;
    }
}
