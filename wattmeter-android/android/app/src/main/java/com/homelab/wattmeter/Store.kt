package com.homelab.wattmeter

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

object Store {
    private const val KEY = "sessions"
    private fun sp(c: Context) = c.applicationContext.getSharedPreferences("wm", Context.MODE_PRIVATE)

    @Synchronized
    fun load(c: Context): MutableList<JSONObject> {
        val a = JSONArray(sp(c).getString(KEY, "[]"))
        return MutableList(a.length()) { a.getJSONObject(it) }
    }

    @Synchronized
    fun save(c: Context, list: List<JSONObject>) {
        val a = JSONArray()
        list.takeLast(60).forEach { a.put(it) }
        sp(c).edit().putString(KEY, a.toString()).apply()
    }

    @Synchronized
    fun add(c: Context, o: JSONObject) { val l = load(c); l.add(o); save(c, l) }
}
