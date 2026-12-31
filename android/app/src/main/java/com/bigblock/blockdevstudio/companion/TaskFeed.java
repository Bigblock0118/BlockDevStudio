package com.bigblock.blockdevstudio.companion;

import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

final class TaskFeed {
    final List<Row> tasks;

    TaskFeed(List<Row> tasks) {
        this.tasks = tasks;
    }

    static TaskFeed parse(String json) throws Exception {
        JSONObject root = new JSONObject(json);
        if (!root.has("projects") || !root.has("tasks") || root.length() != 2) {
            throw new Exception("The desktop task list was not in the expected form.");
        }
        JSONArray projects = root.getJSONArray("projects");
        for (int i = 0; i < projects.length(); i++) {
            JSONObject project = projects.getJSONObject(i);
            if (project.length() != 1 || !project.has("name")) {
                throw new Exception("The desktop task list was not in the expected form.");
            }
            text(project, "name");
        }
        JSONArray rows = root.getJSONArray("tasks");
        List<Row> tasks = new ArrayList<Row>();
        for (int i = 0; i < rows.length(); i++) {
            JSONObject task = rows.getJSONObject(i);
            Control control = task.has("control") ? new Control(task.getJSONObject("control")) : null;
            if (task.length() != (control == null ? 6 : 7) || !task.has("project") || !task.has("title") || !task.has("status")
                || !task.has("createdAt") || !task.has("startedAt") || !task.has("finishedAt")) {
                throw new Exception("The desktop task list was not in the expected form.");
            }
            tasks.add(new Row(text(task, "title"), text(task, "project"), text(task, "status"),
                time(task, "createdAt"), time(task, "startedAt"), time(task, "finishedAt"), control));
        }
        return new TaskFeed(tasks);
    }

    private static String text(JSONObject task, String key) throws Exception {
        if (task.isNull(key)) return null;
        Object value = task.get(key);
        if (!(value instanceof String)) throw new Exception("The desktop task list was not in the expected form.");
        String text = (String) value;
        return text.length() > 120 ? null : text;
    }

    private static String time(JSONObject task, String key) throws Exception {
        if (task.isNull(key)) return null;
        Object value = task.get(key);
        if (!(value instanceof String)) throw new Exception("The desktop task list was not in the expected form.");
        String text = (String) value;
        if (!text.matches("\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z")) {
            throw new Exception("The desktop task list was not in the expected form.");
        }
        return text;
    }

    static final class Control {
        final String action, token, detail;

        Control(JSONObject value) throws Exception {
            action = text(value, "action");
            token = text(value, "token");
            detail = text(value, "detail");
            if (value.length() != 3 || !("start".equals(action) || "approve".equals(action))
                || token == null || !token.matches("[a-f0-9]{48}") || detail == null) {
                throw new Exception("Invalid desktop action.");
            }
        }
    }

    static final class Row {
        final Control control;
        final String title;
        final String project;
        final String status;
        final String createdAt;
        final String startedAt;
        final String finishedAt;

        Row(String title, String project, String status, String createdAt, String startedAt, String finishedAt, Control control) {
            this.control = control;
            this.title = title;
            this.project = project;
            this.status = status;
            this.createdAt = createdAt;
            this.startedAt = startedAt;
            this.finishedAt = finishedAt;
        }
    }
}
