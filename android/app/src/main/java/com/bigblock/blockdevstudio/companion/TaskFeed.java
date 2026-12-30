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
        }
        JSONArray rows = root.getJSONArray("tasks");
        List<Row> tasks = new ArrayList<Row>();
        for (int i = 0; i < rows.length(); i++) {
            JSONObject task = rows.getJSONObject(i);
            if (task.length() != 6 || !task.has("project") || !task.has("title") || !task.has("status")
                || !task.has("createdAt") || !task.has("startedAt") || !task.has("finishedAt")) {
                throw new Exception("The desktop task list was not in the expected form.");
            }
            tasks.add(new Row(text(task, "title"), text(task, "project"), text(task, "status")));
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

    static final class Row {
        final String title;
        final String project;
        final String status;

        Row(String title, String project, String status) {
            this.title = title;
            this.project = project;
            this.status = status;
        }
    }
}
