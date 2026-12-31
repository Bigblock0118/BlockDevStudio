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
import org.json.JSONArray;
import org.json.JSONObject;

/** Android schedules background checks. The open task list checks more frequently. */
public final class PhoneNotifications extends JobService {
    private static final int ID = 41;
    private static final String CHANNEL = "attention";
    private volatile boolean stopped;

    static void schedule(Context context) {
        JobScheduler jobs = context.getSystemService(JobScheduler.class);
        if (jobs.getPendingJob(ID) == null) {
            jobs.schedule(new JobInfo.Builder(ID, new ComponentName(context, PhoneNotifications.class))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPeriodic(15 * 60 * 1000L).build());
        }
    }

    static void stop(Context context) {
        context.getSystemService(JobScheduler.class).cancel(ID);
        context.getSystemService(NotificationManager.class).cancel(ID);
    }

    static void update(Context context, JSONObject feed) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (!manager.areNotificationsEnabled()) return;
        JSONArray tasks = feed.optJSONArray("tasks");
        for (int i = 0; tasks != null && i < tasks.length(); i++) {
            JSONObject task = tasks.optJSONObject(i);
            if (task == null) continue;
            JSONArray steps = task.optJSONArray("steps");
            if (task.optJSONObject("question") == null && !"review".equals(task.optString("status"))
                    && (steps == null || steps.length() == 0)) continue;
            String title = context.getString(R.string.attention);
            manager.createNotificationChannel(new NotificationChannel(CHANNEL, title, NotificationManager.IMPORTANCE_DEFAULT));
            PendingIntent open = PendingIntent.getActivity(context, 0, new Intent(context, TaskListActivity.class),
                PendingIntent.FLAG_IMMUTABLE);
            if (android.os.Build.VERSION.SDK_INT >= 33 && context.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)
                    != android.content.pm.PackageManager.PERMISSION_GRANTED) return;
            manager.notify(ID, new Notification.Builder(context, CHANNEL)
                .setSmallIcon(android.R.drawable.ic_dialog_info).setContentTitle(title)
                .setVisibility(Notification.VISIBILITY_SECRET).setOnlyAlertOnce(true)
                .setContentIntent(open).build());
            return;
        }
        manager.cancel(ID);
    }

    @Override public boolean onStartJob(JobParameters params) {
        stopped = false;
        new Thread(() -> {
            try {
                PhoneStore.Session pc = PhoneStore.load(this);
                if (pc == null) return;
                DesktopConnection.Reply reply = TaskListActivity.tasks(pc);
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
