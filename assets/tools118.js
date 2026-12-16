/* ENTORYX Section118 tools/forecast/assistant. Deterministic catalogue
   logic only - NOT an LLM, no external API, zero budget. Data:
   search.entoryx.bond/data/forecast-data.json + discover-data.json
   (held catalogue pools, sources/dates labelled in the JSON). */
(function () {
"use strict";
var FDATA = "https://search.entoryx.bond/data/forecast-data.json";
var DDATA = "https://search.entoryx.bond/data/discover-data.json";
var MOODS = {
  "feel-good": ["romantic comedy", "comedy film", "comedy drama", "musical film"],
  "laugh": ["comedy film", "romantic comedy", "comedy drama"],
  "tense": ["thriller film", "crime film", "mystery"],
  "cry": ["Drama", "melodrama", "drama film"],
  "family": ["children's film", "adventure film", "fantasy film"],
  "epic": ["adventure film", "historical film", "wuxia", "fantasy film"],
  "learn": ["documentary film", "biographical film", "historical film"],
  "romantic": ["romantic comedy", "melodrama", "Drama"],
  "classic": ["silent film", "Drama", "melodrama"]
};
var MOOD_WORDS = { "feel-good": "feel-good", "feel good": "feel-good", tense: "tense", cry: "cry", epic: "epic", happy: "feel-good", cheerful: "feel-good", fun: "feel-good",
  funny: "laugh", comedy: "laugh", laugh: "laugh", thriller: "tense",
  scary: "tense", horror: "tense", suspense: "tense", sad: "cry",
  emotional: "cry", kids: "family", children: "family", family: "family",
  epic: "epic", adventure: "epic", documentary: "learn", learn: "learn",
  romance: "romantic", romantic: "romantic", love: "romantic", classic: "classic" };

function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
  return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
function fmtDate(iso) {
  if (!iso) return "Date TBA";
  var p = iso.split("-"), months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  return Number(p[2]) + " " + months[Number(p[1]) - 1] + " " + p[0];
}
function daysUntil(iso, now) {
  var t = new Date(iso + "T00:00:00+05:30").getTime();
  var n = (now || new Date()).getTime();
  return Math.ceil((t - n) / 86400000);
}
function countdownText(iso, now) {
  var d = daysUntil(iso, now);
  if (d < 0) return "released " + fmtDate(iso);
  if (d === 0) return "today · " + fmtDate(iso);
  if (d === 1) return "tomorrow · " + fmtDate(iso);
  return "in " + d + " days · " + fmtDate(iso);
}
function confLabel(c) {
  return { dated: "Dated (exact stored date)", confirmed: "OTT confirmed",
    reported: "OTT reported — speculative", expected: "Expected — speculative",
    tba: "TBA — speculative" }[c] || c;
}
/* ---- deterministic assistant parser (rules, not an LLM) ---- */
function parseAsk(q, facets) {
  var s = " " + String(q || "").toLowerCase().replace(/\s+/g, " ").trim() + " ";
  var out = { type: "find", genre: "", language: "", country: "", platform: "",
              mood: "", year: "", decade: "", windowDays: 0, seed: "" };
  var ym = s.match(/\b(19\d{2}|20[0-2]\d)\b/); if (ym) out.year = ym[1];
  var dm = s.match(/\b(19\d0|20[0-2]0)s\b/); if (dm) { out.decade = dm[1] + "s"; out.year = ""; }
  if (/next 24 hours|today|tomorrow/.test(s)) { out.type = "releasing"; out.windowDays = 1; }
  else if (/this week|next 7 days|coming week/.test(s)) { out.type = "releasing"; out.windowDays = 7; }
  else if (/this month|next 30 days|coming month/.test(s)) { out.type = "releasing"; out.windowDays = 30; }
  else if (/next 3 months|next 90 days/.test(s)) { out.type = "releasing"; out.windowDays = 90; }
  else if (/next 6 months/.test(s)) { out.type = "releasing"; out.windowDays = 182; }
  else if (/next (12 months|year)|coming year/.test(s)) { out.type = "releasing"; out.windowDays = 365; }
  else if (/releasing|release|upcoming|coming soon|premier/.test(s)) { out.type = "releasing"; out.windowDays = 30; }
  var like = s.match(/(?:like|similar to|more like)\s+(.+?)\s*$/);
  if (like) { out.type = "recommend"; out.seed = like[1].replace(/[?.!]$/, ""); }
  if (/countdown|when (is|does|will)/.test(s) && !like) {
    out.type = "countdown";
    out.seed = s.replace(/.*?(?:countdown(?: to)?|when (?:is|does|will))\s+/, "")
                .replace(/\s*(release|releasing|come out|premiere)?[?.!]*\s*$/, "").trim();
  }
  Object.keys(MOOD_WORDS).forEach(function (w) {
    if (!out.mood && s.indexOf(" " + w + " ") >= 0) out.mood = MOOD_WORDS[w];
  });
  function pick(list, key) {
    (list || []).slice().sort(function (a, b) { return b.length - a.length; })
      .forEach(function (v) {
        if (!out[key] && v && s.indexOf(" " + v.toLowerCase() + " ") >= 0) out[key] = v;
      });
  }
  if (facets) { pick(facets.genres, "genre"); pick(facets.languages, "language");
                pick(facets.countries, "country"); pick(facets.platforms, "platform"); }
  if (/netflix/.test(s)) out.platform = "Netflix";
  if (/prime/.test(s)) out.platform = "Prime Video";
  if (/hotstar|jiohotstar/.test(s)) out.platform = "JioHotstar";
  if (/zee5/.test(s)) out.platform = "ZEE5";
  if (/sony/.test(s)) out.platform = "Sony LIV";
  return out;
}
function facetsOf(data) {
  function uniq(i) { var m = {}; data.films.forEach(function (f) { if (f[i]) m[f[i]] = 1; });
    return Object.keys(m); }
  var pm = {}; data.ott.forEach(function (o) { pm[o[3]] = 1; });
  return { genres: uniq(3), languages: uniq(4), countries: uniq(5), platforms: Object.keys(pm) };
}
function filterFilms(data, q) {
  var genres = q.mood ? (MOODS[q.mood] || []) : (q.genre ? [q.genre] : []);
  return data.films.filter(function (f) {
    if (genres.length && genres.indexOf(f[3]) < 0) return false;
    if (q.language && f[4] !== q.language) return false;
    if (q.country && f[5] !== q.country) return false;
    if (q.year && String(f[2]) !== q.year) return false;
    if (q.decade && Math.floor(f[2] / 10) * 10 + "s" !== q.decade) return false;
    return true;
  }).sort(function (a, b) { return b[2] - a[2] || (a[0] < b[0] ? -1 : 1); });
}
function recommend(data, seedTitle, limit) {
  var needle = String(seedTitle || "").toLowerCase().trim();
  if (!needle) return { seed: null, picks: [] };
  var seed = data.films.filter(function (f) { return f[0].toLowerCase() === needle; })[0]
    || data.films.filter(function (f) { return f[0].toLowerCase().indexOf(needle) >= 0; })
         .sort(function (a, b) { return a[0].length - b[0].length; })[0];
  if (!seed) return { seed: null, picks: [] };
  var picks = data.films.filter(function (f) { return f[1] !== seed[1]; }).map(function (f) {
    var score = 0, why = [];
    if (seed[6] && f[6] === seed[6]) { score += 5; why.push("same franchise (" + f[6] + ")"); }
    if (f[3] === seed[3]) { score += 3; why.push("same genre (" + f[3] + ")"); }
    if (f[4] === seed[4]) { score += 2; why.push("same language (" + f[4] + ")"); }
    if (f[5] === seed[5]) { score += 2; why.push("same country (" + f[5] + ")"); }
    if (Math.floor(f[2] / 10) === Math.floor(seed[2] / 10)) { score += 1; why.push("same decade"); }
    return { film: f, score: score, why: why };
  }).filter(function (p) { return p.score >= 5; })
    .sort(function (a, b) { return b.score - a.score || b.film[2] - a.film[2]
      || (a.film[0] < b.film[0] ? -1 : 1); })
    .slice(0, limit || 12);
  return { seed: seed, picks: picks };
}
function buildICS(items, stamp) {
  function dt(iso) { return iso.replace(/-/g, ""); }
  var lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//ENTORYX//Forecast//EN"];
  items.filter(function (x) { return x.d; }).forEach(function (x, i) {
    var end = new Date(new Date(x.d + "T00:00:00Z").getTime() + 86400000)
      .toISOString().slice(0, 10);
    lines.push("BEGIN:VEVENT", "UID:entoryx-" + i + "-" + dt(x.d) + "@entoryx.bond",
      "DTSTAMP:" + (stamp || "20261216T000000Z"),
      "DTSTART;VALUE=DATE:" + dt(x.d), "DTEND;VALUE=DATE:" + dt(end),
      "SUMMARY:" + String(x.t).replace(/[,;\\]/g, " ") + " — ENTORYX release",
      "DESCRIPTION:" + confLabel(x.conf) + " · " + x.u, "URL:" + x.u, "END:VEVENT");
  });
  lines.push("END:VCALENDAR");
  return lines.join("\r\n") + "\r\n";
}
var api = { MOODS: MOODS, parseAsk: parseAsk, facetsOf: facetsOf, filterFilms: filterFilms,
  recommend: recommend, buildICS: buildICS, countdownText: countdownText,
  confLabel: confLabel, fmtDate: fmtDate, daysUntil: daysUntil };
if (typeof module !== "undefined" && module.exports) { module.exports = api; }
if (typeof document === "undefined") return;

/* ---- browser layer ---- */
var cache = {};
function getJSON(url) {
  if (!cache[url]) cache[url] = fetch(url).then(function (r) {
    if (!r.ok) throw new Error(url + " " + r.status); return r.json(); });
  return cache[url];
}
function follows() {
  try { var v = JSON.parse(localStorage.getItem("entoryx.follow.v1") || "[]");
    return Array.isArray(v) ? v : []; } catch (e) { return []; }
}
function setFollows(v) { try { localStorage.setItem("entoryx.follow.v1", JSON.stringify(v)); } catch (e) {} }
function isFollowing(u) { return follows().some(function (x) { return x.u === u; }); }
function toggleFollow(item) {
  var v = follows(), on = !isFollowing(item.u);
  setFollows(on ? v.concat([item]) : v.filter(function (x) { return x.u !== item.u; }));
  return on;
}
function itemRow(x) {
  var on = isFollowing(x.u);
  return '<li><a href="' + esc(x.u) + '">' + esc(x.t) + '</a> <span class="meta">'
    + esc([x.ind, x.lang, x.kind].filter(Boolean).join(" · ")) + ' · '
    + esc(countdownText(x.d)) + ' · ' + esc(confLabel(x.conf)) + '</span> '
    + '<button type="button" class="btn glass" data-follow="' + esc(x.u) + '" data-t="'
    + esc(x.t) + '" data-d="' + esc(x.d || "") + '" data-conf="' + esc(x.conf)
    + '" data-ind="' + esc(x.ind || "") + '" aria-pressed="' + on + '">'
    + (on ? "✓ Following" : "+ Follow") + "</button></li>";
}
function wireFollow(scope) {
  scope.querySelectorAll("[data-follow]").forEach(function (b) {
    b.addEventListener("click", function () {
      var on = toggleFollow({ u: b.getAttribute("data-follow"), t: b.getAttribute("data-t"),
        d: b.getAttribute("data-d") || null, conf: b.getAttribute("data-conf"),
        ind: b.getAttribute("data-ind"), kind: "release", lang: "" });
      b.setAttribute("aria-pressed", String(on));
      b.textContent = on ? "✓ Following" : "+ Follow";
      var live = document.getElementById("list-live");
      if (live) live.textContent = on ? "Following — stored only in this browser. See Your List to export a calendar."
                                      : "Unfollowed.";
    });
  });
}
function filmCard(f, why) {
  return '<article class="card"><div class="body"><h3><a href="' + esc(f[1]) + '">'
    + esc(f[0]) + '</a></h3><p class="cm">'
    + esc([f[2], f[3], f[4], f[5], f[6]].filter(Boolean).join(" · ")) + "</p>"
    + (why ? '<p class="meta">' + esc(why) + "</p>" : "") + "</div></article>";
}
function shareLink(params) {
  var u = new URL("https://entoryx.bond/tools/");
  Object.keys(params).forEach(function (k) { if (params[k]) u.searchParams.set(k, params[k]); });
  return u.toString();
}
function copyText(txt, btn) {
  function done() { if (btn) { var o = btn.textContent; btn.textContent = "Copied ✓";
    setTimeout(function () { btn.textContent = o; }, 1800); } }
  if (navigator.clipboard && navigator.clipboard.writeText)
    navigator.clipboard.writeText(txt).then(done, done);
  else { var ta = document.createElement("textarea"); ta.value = txt;
    document.body.appendChild(ta); ta.select(); try { document.execCommand("copy"); } catch (e) {}
    ta.remove(); done(); }
}

/* assistant (search / pulse / discover / tools) */
function answerAsk(q, out) {
  out.innerHTML = '<p class="meta">Checking the ENTORYX catalogue…</p>';
  Promise.all([getJSON(DDATA), getJSON(FDATA)]).then(function (ds) {
    var data = ds[0], fc = ds[1], parsed = parseAsk(q, facetsOf(data));
    var head = '<p class="meta">Catalogue assistant (deterministic rules over held ENTORYX data — not an LLM, no live web). '
      + 'Understood: ' + esc(parsed.type)
      + esc([parsed.mood && "mood " + parsed.mood, parsed.genre, parsed.language,
             parsed.country, parsed.platform, parsed.year, parsed.decade,
             parsed.windowDays && parsed.windowDays + "-day window",
             parsed.seed && "“" + parsed.seed + "”"].filter(Boolean).join(" · ") || "general")
      + ".</p>";
    if (parsed.type === "releasing") {
      var key = parsed.windowDays === 1 ? "24h" : parsed.windowDays === 7 ? "7d"
        : parsed.windowDays === 30 ? "30d" : parsed.windowDays === 90 ? "90d"
        : parsed.windowDays === 182 ? "6mo" : "12mo";
      var w = fc.windows[key];
      out.innerHTML = head + "<p><b>" + w.total + " dated releases</b> in the next "
        + esc(key) + " (" + w.theatrical_dated + " theatrical dated · " + w.ott_confirmed
        + " OTT confirmed · " + w.ott_reported + " OTT reported/speculative). "
        + 'Full forecast: <a href="/forecast/">entoryx.bond/forecast</a></p><ul class="plain">'
        + w.items.slice(0, 12).map(itemRow).join("") + "</ul>";
    } else if (parsed.type === "recommend") {
      var r = recommend(data, parsed.seed, 12);
      out.innerHTML = head + (r.seed
        ? "<p>Because you named <b>" + esc(r.seed[0]) + "</b> (" + esc(r.seed[2]) + " · "
          + esc(r.seed[3]) + " · " + esc(r.seed[4]) + "), same-attribute picks from the discover pool:</p>"
          + '<div class="grid">' + r.picks.map(function (p) {
              return filmCard(p.film, "Match " + p.score + ": " + p.why.join("; ") + "."); }).join("") + "</div>"
        : '<p>No title matching “' + esc(parsed.seed) + '” in the discover pool (10,669-film sample). '
          + 'Try <a href="/search/">full catalogue search</a>.</p>');
    } else if (parsed.type === "countdown") {
      var needle = parsed.seed.toLowerCase();
      var hits = fc.next_30.concat(fc.windows["12mo"].items).filter(function (x) {
        return x.t.toLowerCase().indexOf(needle) >= 0; });
      var seen = {}; hits = hits.filter(function (x) {
        var k = x.u + x.d; if (seen[k]) return false; seen[k] = 1; return true; }).slice(0, 8);
      out.innerHTML = head + (hits.length
        ? '<ul class="plain">' + hits.map(itemRow).join("") + "</ul>"
        : '<p>No dated release matching “' + esc(parsed.seed) + '” in the 12-month forecast. '
          + 'It may be expected/TBA (speculative) — see <a href="/upcoming/">Upcoming</a>.</p>');
    } else if (parsed.platform) {
      var ott = data.ott.filter(function (o) { return o[3] === parsed.platform; });
      out.innerHTML = head + "<p><b>" + ott.length + " " + esc(parsed.platform)
        + " listings</b> in the held OTT pool (statuses as stored):</p><ul class=\"plain\">"
        + ott.slice(0, 15).map(function (o) {
            return '<li><a href="' + esc(o[1]) + '">' + esc(o[0]) + '</a> <span class="meta">'
              + esc([o[4], o[2], o[5]].join(" · ")) + "</span></li>"; }).join("") + "</ul>";
    } else {
      var films = filterFilms(data, parsed);
      out.innerHTML = head + "<p><b>" + films.length.toLocaleString("en-IN")
        + " matches</b> in the discover pool (10,669-film stratified sample, not the whole catalogue). Newest first:</p>"
        + '<div class="grid">' + films.slice(0, 12).map(function (f) { return filmCard(f); }).join("") + "</div>"
        + '<p class="meta">Refine in <a href="/discover/">Discover</a> or share this ask: '
        + '<button type="button" class="btn glass" data-copyask>Copy shareable link</button></p>';
      var cb = out.querySelector("[data-copyask]");
      if (cb) cb.addEventListener("click", function () { copyText(shareLink({ ask: q }), cb); });
    }
    wireFollow(out);
  }).catch(function () {
    out.innerHTML = '<p class="meta">Catalogue data could not be loaded. Try <a href="/search/">Search</a> or <a href="/discover/">Discover</a>.</p>';
  });
}
document.querySelectorAll("[data118-assistant]").forEach(function (box) {
  var form = box.querySelector("form"), input = box.querySelector("input"), out = box.querySelector("[data118-out]");
  if (!form || !input || !out) return;
  form.addEventListener("submit", function (e) { e.preventDefault(); answerAsk(input.value, out); });
  box.querySelectorAll("[data118-example]").forEach(function (b) {
    b.addEventListener("click", function () { input.value = b.getAttribute("data118-example"); answerAsk(input.value, out); });
  });
});

/* forecast page */
var fcRoot = document.querySelector("[data118-forecast]");
if (fcRoot) getJSON(FDATA).then(function (fc) {
  var list = fcRoot.querySelector("[data118-window-list]");
  function show(key) {
    var w = fc.windows[key];
    list.innerHTML = "<p><b>" + w.total + " dated releases</b> · " + w.theatrical_dated
      + " theatrical (exact stored date) · " + w.ott_confirmed + " OTT confirmed · "
      + w.ott_reported + " OTT reported (speculative). Showing " + Math.min(60, w.items.length) + ".</p>"
      + '<ul class="plain">' + w.items.slice(0, 60).map(itemRow).join("") + "</ul>";
    wireFollow(list);
    fcRoot.querySelectorAll("[data118-window]").forEach(function (b) {
      b.setAttribute("aria-pressed", String(b.getAttribute("data118-window") === key)); });
  }
  fcRoot.querySelectorAll("[data118-window]").forEach(function (b) {
    b.addEventListener("click", function () { show(b.getAttribute("data118-window")); }); });
  show("7d");
  var seasonBox = fcRoot.querySelector("[data118-seasons]");
  if (seasonBox) {
    seasonBox.innerHTML = Object.keys(fc.seasonal).map(function (k) {
      var s = fc.seasonal[k];
      return "<h3>" + esc(k.replace(/-/g, " ")) + " — " + s.total + " dated releases</h3>"
        + '<ul class="plain">' + s.items.slice(0, 8).map(itemRow).join("") + "</ul>";
    }).join("");
    wireFollow(seasonBox);
  }
  var spec = fcRoot.querySelector("[data118-speculative]");
  if (spec) spec.innerHTML = '<ul class="plain">' + fc.speculative_sample.slice(0, 20).map(function (x) {
    return '<li><a href="' + esc(x.u) + '">' + esc(x.t) + '</a> <span class="meta">'
      + esc([x.ind, x.lang, x.conf === "expected"
          ? ((x.month ? x.month + " " : "") + x.year + " expected") : "date TBA"].join(" · "))
      + " — speculative</span></li>"; }).join("") + "</ul>";
  /* return-visitor: since last visit + followed countdowns */
  var rv = fcRoot.querySelector("[data118-return]");
  if (rv) {
    var last = null;
    try { last = localStorage.getItem("entoryx.lastvisit.v1"); } catch (e) {}
    var fol = follows().filter(function (x) { return x.d; })
      .sort(function (a, b) { return a.d < b.d ? -1 : 1; });
    rv.innerHTML = (last ? "<p>Welcome back — last visit " + esc(last.slice(0, 10))
        + ". Next 7 days hold <b>" + fc.windows["7d"].total + " dated releases</b>.</p>"
        : "<p>First visit noted in this browser only — follow releases below and they will count down here on return.</p>")
      + (fol.length ? "<h3>Your followed releases</h3><ul class=\"plain\">"
          + fol.map(itemRow).join("") + "</ul>"
          + '<button type="button" class="btn glass" data118-ics>Export followed releases (.ics)</button>'
        : '<p class="meta">No followed releases yet — use + Follow on any release.</p>');
    wireFollow(rv);
    var ics = rv.querySelector("[data118-ics]");
    if (ics) ics.addEventListener("click", function () { downloadICS(follows()); });
    try { localStorage.setItem("entoryx.lastvisit.v1", new Date().toISOString()); } catch (e) {}
  }
}).catch(function () {});
function downloadICS(items) {
  var blob = new Blob([buildICS(items)], { type: "text/calendar" });
  var a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = "entoryx-followed-releases.ics";
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
}

/* season pages */
document.querySelectorAll("[data118-season]").forEach(function (box) {
  getJSON(FDATA).then(function (fc) {
    var s = fc.seasonal[box.getAttribute("data118-season")];
    if (!s) return;
    box.innerHTML = '<ul class="plain">' + s.items.map(itemRow).join("") + "</ul>";
    wireFollow(box);
  }).catch(function () {});
});

/* tools page */
var tools = document.querySelector("[data118-tools]");
if (tools) {
  var out = tools.querySelector("[data118-tools-out]");
  var params = new URLSearchParams(location.search);
  function renderFilms(title, films, whyFn, shareParams) {
    out.innerHTML = "<h2>" + esc(title) + "</h2><p class=\"meta\">" + films.length
      + " in the discover pool (10,669-film sample). Showing newest 24.</p>"
      + '<div class="grid">' + films.slice(0, 24).map(function (f) {
          return filmCard(f, whyFn ? whyFn(f) : null); }).join("") + "</div>"
      + '<p><button type="button" class="btn glass" data118-share>Copy shareable link</button> '
      + '<button type="button" class="btn glass" data118-card>Copy share card text</button></p>';
    out.querySelector("[data118-share]").addEventListener("click", function () {
      copyText(shareLink(shareParams), this); });
    out.querySelector("[data118-card]").addEventListener("click", function () {
      var top = films.slice(0, 5).map(function (f) { return "• " + f[0] + " (" + f[2] + ")"; }).join("\n");
      copyText("ENTORYX picks — " + title + "\n" + top + "\n" + shareLink(shareParams), this); });
  }
  function run(kind, value) {
    getJSON(DDATA).then(function (data) {
      if (kind === "mood") {
        var genres = MOODS[value] || [];
        renderFilms("Mood: " + value, filterFilms(data, { mood: value }),
          function (f) { return "Mood mapping (editorial, deterministic): " + value
            + " → " + genres.join(", ") + "; this film is " + f[3] + "."; }, { mood: value });
      } else if (kind === "genre") {
        renderFilms("Genre: " + value, filterFilms(data, { genre: value }), null, { genre: value });
      } else if (kind === "platform") {
        var ott = data.ott.filter(function (o) { return o[3] === value; });
        out.innerHTML = "<h2>Platform: " + esc(value) + "</h2><p class=\"meta\">" + ott.length
          + " held OTT listings with stored status.</p><ul class=\"plain\">"
          + ott.map(function (o) { return '<li><a href="' + esc(o[1]) + '">' + esc(o[0])
              + '</a> <span class="meta">' + esc([o[4], o[2], o[5]].join(" · ")) + "</span></li>"; }).join("")
          + '</ul><p><button type="button" class="btn glass" data118-share>Copy shareable link</button></p>';
        out.querySelector("[data118-share]").addEventListener("click", function () {
          copyText(shareLink({ platform: value }), this); });
      } else if (kind === "seed") {
        var r = recommend(data, value, 24);
        if (!r.seed) { out.innerHTML = '<p class="meta">No seed title matching “' + esc(value)
          + '” in the discover pool. Try full <a href="/search/">search</a>.</p>'; return; }
        out.innerHTML = "<h2>More like " + esc(r.seed[0]) + "</h2><p class=\"meta\">Deterministic "
          + "attribute scoring (franchise 5 · genre 3 · language 2 · country 2 · decade 1), explained per pick.</p>"
          + '<div class="grid">' + r.picks.map(function (p) {
              return filmCard(p.film, "Match " + p.score + ": " + p.why.join("; ") + "."); }).join("") + "</div>"
          + '<p><button type="button" class="btn glass" data118-share>Copy shareable link</button></p>';
        out.querySelector("[data118-share]").addEventListener("click", function () {
          copyText(shareLink({ seed: value }), this); });
      }
    }).catch(function () { out.innerHTML = '<p class="meta">Pool could not be loaded.</p>'; });
  }
  tools.querySelectorAll("[data118-mood]").forEach(function (b) {
    b.addEventListener("click", function () { run("mood", b.getAttribute("data118-mood")); }); });
  [["genre", "t-genre"], ["platform", "t-platform"]].forEach(function (pair) {
    var sel = document.getElementById(pair[1]);
    if (sel) sel.addEventListener("change", function () { if (sel.value) run(pair[0], sel.value); });
  });
  var seedForm = tools.querySelector("[data118-seed-form]");
  if (seedForm) seedForm.addEventListener("submit", function (e) {
    e.preventDefault(); run("seed", seedForm.querySelector("input").value); });
  /* countdown strip */
  var cd = tools.querySelector("[data118-countdowns]");
  if (cd) getJSON(FDATA).then(function (fc) {
    function tick() {
      cd.innerHTML = '<ul class="plain">' + fc.next_30.slice(0, 10).map(itemRow).join("") + "</ul>";
      wireFollow(cd);
    }
    tick(); setInterval(tick, 60000);
  }).catch(function () {});
  if (params.get("mood")) run("mood", params.get("mood"));
  else if (params.get("genre")) run("genre", params.get("genre"));
  else if (params.get("platform")) run("platform", params.get("platform"));
  else if (params.get("seed")) run("seed", params.get("seed"));
  else if (params.get("ask")) {
    var box = document.querySelector("[data118-assistant] input");
    var aout = document.querySelector("[data118-assistant] [data118-out]");
    if (box && aout) { box.value = params.get("ask"); answerAsk(params.get("ask"), aout); }
  }
}

/* discover: build filter options from the same pool (static options removed
   for main-package net-zero; values/counts identical, computed live) */
if (document.getElementById("discover-form")) {
  getJSON(DDATA).then(function (data) {
    function fill(id, counts) {
      var sel = document.getElementById(id); if (!sel) return;
      var keep = sel.value;
      Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a] || (a < b ? -1 : 1); })
        .forEach(function (v) {
          var o = document.createElement("option");
          o.value = v; o.textContent = v + " (" + counts[v] + ")"; sel.appendChild(o); });
      sel.value = keep;
    }
    function count(idx, rows) { var m = {}; rows.forEach(function (r) {
      if (r[idx]) m[r[idx]] = (m[r[idx]] || 0) + 1; }); return m; }
    fill("f-genre", count(3, data.films));
    fill("f-language", count(4, data.films));
    fill("f-country", count(5, data.films));
    fill("f-franchise", count(6, data.films));
    fill("f-platform", count(3, data.ott));
    var dec = {}; data.films.forEach(function (f) {
      if (f[2]) { var d = Math.floor(f[2] / 10) * 10 + "s"; dec[d] = (dec[d] || 0) + 1; } });
    var dsel = document.getElementById("f-decade");
    if (dsel) Object.keys(dec).sort().reverse().forEach(function (d) {
      var o = document.createElement("option");
      o.value = d; o.textContent = d + " (" + dec[d] + ")"; dsel.appendChild(o); });
  }).catch(function () {});
}

/* saved page: followed releases + calendar export */
var savedBox = document.querySelector("[data118-saved-follow]");
if (savedBox) {
  function renderSaved() {
    var fol = follows().sort(function (a, b) { return (a.d || "9999") < (b.d || "9999") ? -1 : 1; });
    savedBox.innerHTML = fol.length
      ? '<ul class="plain">' + fol.map(itemRow).join("") + "</ul>"
        + '<p><button type="button" class="btn glass" data118-ics>Export followed releases (.ics)</button> '
        + '<button type="button" class="btn glass" data118-clear-follow>Clear follows</button></p>'
      : '<p class="meta">No followed releases yet. Follow any release on the <a href="/forecast/">forecast</a> '
        + 'or <a href="/tools/">tools</a> page — stored only in this browser, no account.</p>';
    wireFollow(savedBox);
    savedBox.querySelectorAll("[data-follow]").forEach(function (b) {
      b.addEventListener("click", function () { setTimeout(renderSaved, 0); }); });
    var ics = savedBox.querySelector("[data118-ics]");
    if (ics) ics.addEventListener("click", function () { downloadICS(follows()); });
    var clr = savedBox.querySelector("[data118-clear-follow]");
    if (clr) clr.addEventListener("click", function () { setFollows([]); renderSaved(); });
  }
  renderSaved();
}
})();
