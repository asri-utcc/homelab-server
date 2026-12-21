# ยุทธภพโฮมแล็บ (wuxia.html) — source parts

`public/wuxia.html` is assembled from these parts:

    { cat 01-head.html; echo '<script type="module">'; cat 02-core.js 03-world.js 03b-npcs.js 04-app.js; echo '</script>'; echo '</body>'; echo '</html>'; } > ../public/wuxia.html

Parts are plain JS so `node --check` (cc-guard) can verify syntax.
