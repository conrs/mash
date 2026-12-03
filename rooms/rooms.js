// con.rs/rooms: who was at an event, from its chat, so the people there can find each other. The data and what a
// personal link records live in the invite Worker (vergil-waitlist, src/rooms.js). ?e=<room>&p=<personal code>.
(function () {
  "use strict";
  var local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  var API = local ? "http://localhost:8787" : "https://invite.matt-d11.workers.dev";
  var SITEKEY = local ? "1x00000000000000000000AA" : "0x4AAAAAAFsNDUfHOF7eumR1";
  var $ = function (id) { return document.getElementById(id); };
  var load = function (k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
  var store = function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  // The code moves from the address bar to this browser, so a screenshot or a shared link doesn't carry it.
  var params = new URLSearchParams(location.search);
  var CODE = params.get("p") || load("rooms:p");
  if (params.get("p")) { store("rooms:p", CODE); params.delete("p"); history.replaceState(null, "", location.pathname + (params.toString() ? "?" + params : "")); }
  var ROOM = params.get("e");

  function post(kind, o) {
    if (!CODE || !ME) return;
    o.p = CODE; o.room = ROOM; o.kind = kind;
    fetch(API + "/v1/rooms/signal", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(o), keepalive: true })
      .then(function (r) { return r.json(); }).then(function (j) { if (j && j.match) matched(j.match, true); }).catch(function () {});
  }

  // ---- mutual stars: both people see the match, with the other's links
  var matches = {}, conns = [];
  function matched(m, fresh) {
    if (matches[m.ref]) return;
    conns.push(m); if (mode === "graph") graph();
    var box = $("matches");
    if (!box.firstChild) { box.appendChild(el("h2", null, "Your matches")); box.appendChild(el("p", "sub", "You starred each other. Say hi.")); }
    var row = el("div", "match"), b = el("b", null, m.name);
    row.appendChild(b);
    m.links.forEach(function (l) {
      var a = el("a", null, l.label); a.href = l.url; a.target = "_blank"; a.rel = "noopener noreferrer";
      a.addEventListener("click", function () { post("go", { to: m.ref, link: l.label }); });
      row.appendChild(document.createTextNode(" · ")); row.appendChild(a);
    });
    if (!m.links.length) row.appendChild(el("span", "n", " · no links posted"));
    box.appendChild(row); box.hidden = false; matches[m.ref] = true;
    if (fresh) { var t = $("toast"); t.textContent = "It's a match! You and " + m.name.split(" ")[0] + " starred each other."; t.hidden = false; clearTimeout(t._h); t._h = setTimeout(function () { t.hidden = true; }, 4000); }
  }

  var ME = null, people = [], cards = [], keen = new Set(), skip = new Set(), want = new Set(), cur = null, showSk = false, hist = [], queue = [], mode;

  Promise.all([
    ROOM ? fetch(API + "/v1/rooms/" + encodeURIComponent(ROOM)).then(function (r) { return r.ok ? r.json() : null; }) : Promise.resolve(null),
    CODE ? fetch(API + "/v1/rooms/me?p=" + encodeURIComponent(CODE) + (ROOM ? "&room=" + encodeURIComponent(ROOM) : "")).then(function (r) { return r.ok ? r.json() : null; }) : Promise.resolve(null)
  ]).then(function (res) { start(res[0], res[1]); }, function () { $("status").textContent = "Couldn't load this page. Try again in a bit."; });

  function start(data, me) {
    ME = me;
    if (me) {
      $("hello").hidden = false;
      $("hello").textContent = "Hi " + me.name.split(" ")[0] + ". This link is yours: it records that you opened it, whose profiles you look at and whose links you click. If someone you star stars you back, you'll both see it here. Nothing else.";
      $("who").hidden = true;
      $("removeMe").hidden = false;
    }
    if (!data) {
      $("status").textContent = ROOM ? "We couldn't find that event." : "";
      if (me && me.rooms.length) {
        $("rooms").hidden = false;
        me.rooms.forEach(function (r) { var a = el("a", null, r.title); a.href = "?e=" + encodeURIComponent(r.slug); $("roomList").appendChild(a); });
      }
      return;
    }
    $("status").hidden = true;
    document.title = data.room.title;
    $("title").textContent = data.room.title;
    $("subtitle").textContent = (data.room.subtitle ? data.room.subtitle + " · " : "") + data.people.length + " people. People who posted fewer links come first. Tap anyone to see their profile.";
    $("caveat").textContent = data.room.note || "";
    if (data.room.url) { var a = el("a", null, "The event's page"); a.href = data.room.url; a.target = "_blank"; a.rel = "noopener noreferrer"; $("evLink").appendChild(a); $("evLink").hidden = false; }
    // never yourself
    people = data.people.filter(function (p) { return !me || p.ref !== me.ref; });
    var idx = {}; people.forEach(function (p, i) { idx[p.ref] = i; });
    if (me) {
      (me.mutual || []).forEach(function (m) { matched(m, false); });
      me.interested.forEach(function (r) { if (r in idx) keen.add(idx[r]); });
      me.skipped.forEach(function (r) { if (r in idx) skip.add(idx[r]); });
      var rate = me.rate.filter(function (r) { return r in idx; });
      if (rate.length) askRate(rate.map(function (r) { return idx[r]; }));
    }
    people.forEach(function (p, i) { cards.push(card(p, i)); $("cards").appendChild(cards[i]); });
    topics(me);
    if (me) $("graphTab").hidden = false;
    mode = load("rooms:mode") || (matchMedia("(max-width:700px)").matches ? "swipe" : "list");
    if (mode === "graph" && !me) mode = "list";
    var picked = (me && me.picked) || load("rooms:topics");
    if (picked) { want = new Set(picked); begin(false); } else $("pick").hidden = false;
  }

  // ---- people
  function profile(p) {
    var f = document.createDocumentFragment();
    var h = el("h2", null, p.name); f.appendChild(h);
    if (p.location) f.appendChild(el("p", "loc", p.location));
    if (p.blurb) f.appendChild(el("p", null, p.blurb));
    [["Looking for", p.asks], ["Offers", p.offers]].forEach(function (kv) { if (!kv[1]) return; var e = el("p", "kv"); e.appendChild(el("b", null, kv[0] + " ")); e.appendChild(document.createTextNode(kv[1])); f.appendChild(e); });
    if (p.topics.length) { var m = el("p", "meta"); p.topics.forEach(function (t) { m.appendChild(el("span", null, t)); }); f.appendChild(m); }
    if (p.links.length) {
      var ul = el("ul", "links");
      p.links.forEach(function (l) {
        var li = el("li"), a = el("a", null, l.label);
        a.href = l.url; a.target = "_blank"; a.rel = "noopener noreferrer";
        a.addEventListener("click", function () { post("go", { to: p.ref, link: l.label }); });
        li.appendChild(a); li.appendChild(document.createTextNode(" ")); li.appendChild(el("span", "n", "posted " + l.posts + "×")); ul.appendChild(li);
      });
      f.appendChild(ul);
    } else f.appendChild(el("p", "n", "No links posted in the chat."));
    return f;
  }
  function card(p, i) {
    var c = el("article", "card" + (p.posts > 10 ? " quiet" : p.posts > 3 ? " soft" : ""));
    c.tabIndex = 0; c.setAttribute("role", "button"); c.dataset.i = i;
    var h = el("h2", null, p.name); c.appendChild(h);
    if (p.location) { h.appendChild(document.createTextNode(" ")); h.appendChild(el("span", "loc", p.location)); }
    if (p.blurb) c.appendChild(el("p", "blurb", p.blurb));
    var m = el("p", "meta"); p.topics.forEach(function (t) { m.appendChild(el("span", null, t)); });
    if (p.links.length) m.appendChild(el("span", "nl", p.links.length + " link" + (p.links.length > 1 ? "s" : "") + " · posted " + p.posts + "×"));
    c.appendChild(m);
    c._text = [p.name, p.blurb, p.asks, p.offers, p.location].concat(p.topics, p.more).join(" ").toLowerCase();
    c.addEventListener("click", function () { open(i); });
    c.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(i); } });
    return c;
  }
  function star(i) {
    var h = cards[i].querySelector("h2"), s = h.querySelector(".star");
    if (keen.has(i) && !s) { s = el("span", "star", " ★"); h.firstChild.after(s); } else if (!keen.has(i) && s) s.remove();
  }
  function setKeen(i, k) { if (keen.has(i) === k) return; if (k) keen.add(i); else keen.delete(i); post("interest", { to: people[i].ref, on: k }); star(i); }
  function setSkip(i, k) { if (skip.has(i) === k) return; if (k) skip.add(i); else skip.delete(i); post("skip", { to: people[i].ref, on: k }); apply(); }

  // ---- topics: the picker comes first; an empty set means everyone
  function topics(me) {
    var count = {};
    people.forEach(function (p) { p.topics.forEach(function (t) { count[t] = (count[t] || 0) + 1; }); });
    var all = Object.keys(count).sort(function (a, b) { return count[b] - count[a] || a.localeCompare(b); });
    // a person's own topics, and any topic named in what they wrote
    if (me) {
      var said = [me.blurb, me.asks, me.offers].concat(me.more || []).join(" ").toLowerCase();
      all.forEach(function (t) { if (me.topics.indexOf(t) >= 0 || new RegExp("\\b" + t.replace(/[^a-z0-9 &]/g, "").replace(/ /g, "\\s*") + "\\b").test(said)) want.add(t); });
      if (want.size) $("pickNote").textContent = "We ticked the ones you mentioned. Tap topics on or off, then we'll show you the people who match.";
    }
    all.forEach(function (t) { var b = el("button", null, t); b.type = "button"; b.dataset.t = t; b.appendChild(el("span", "c", count[t])); $("chips").appendChild(b); });
    paint();
  }
  function paint() { Array.prototype.forEach.call($("chips").children, function (b) { b.classList.toggle("on", want.has(b.dataset.t)); }); }
  $("chips").addEventListener("click", function (e) { var b = e.target.closest("button"); if (!b) return; var t = b.dataset.t; if (want.has(t)) want.delete(t); else want.add(t); paint(); });
  function fits(i) { return !want.size || people[i].topics.some(function (t) { return want.has(t); }); }
  function begin(save) {
    if (save !== false) { store("rooms:topics", Array.from(want)); post("topics", { topics: Array.from(want) }); }
    $("pick").hidden = true; $("main").hidden = false;
    $("tl").textContent = want.size ? "Showing: " + Array.from(want).join(", ") : "Showing everyone";
    hist = []; setMode(mode);
  }
  $("start").addEventListener("click", begin);
  $("all").addEventListener("click", function () { want.clear(); paint(); begin(); });
  $("change").addEventListener("click", function () { $("main").hidden = true; $("pick").hidden = false; paint(); scrollTo(0, 0); });

  // ---- the list
  function apply() {
    var s = $("q").value.trim().toLowerCase();
    cards.forEach(function (c, i) { c.classList.toggle("hide", (!showSk && skip.has(i)) || !!(s && c._text.indexOf(s) < 0) || !fits(i)); });
    var sb = $("showsk"); sb.classList.toggle("hide", !skip.size); sb.textContent = showSk ? "Hide skipped" : "Show " + skip.size + " skipped";
  }
  $("q").addEventListener("input", apply);
  $("showsk").addEventListener("click", function () { showSk = !showSk; apply(); });

  // ---- the profile dialog
  var dlg = $("dlg");
  $("dlgFine").textContent = "They only find out if they star you too. Then you both see it's a match.";
  function showDlg() {
    var k = keen.has(cur); $("keen").setAttribute("aria-pressed", k);
    $("keen").textContent = k ? "Interested ✓ (tap to undo)" : "Interested in meeting";
    $("dskip").textContent = skip.has(cur) ? "Skipped (tap to undo)" : "Skip";
  }
  function open(i) { cur = i; $("body").replaceChildren(profile(people[i])); showDlg(); dlg.showModal(); post("view", { to: people[i].ref }); }
  dlg.querySelector(".x").addEventListener("click", function () { dlg.close(); });
  dlg.addEventListener("click", function (e) { if (e.target === dlg) dlg.close(); });
  $("keen").addEventListener("click", function () { setKeen(cur, !keen.has(cur)); if (keen.has(cur)) setSkip(cur, false); showDlg(); });
  $("dskip").addEventListener("click", function () { setSkip(cur, !skip.has(cur)); if (skip.has(cur)) { setKeen(cur, false); dlg.close(); } showDlg(); });

  // ---- the deck: everyone not yet skipped or starred who fits the topics, in the page's order
  var deck = $("deck");
  function fill() { queue = []; people.forEach(function (p, i) { if (!keen.has(i) && !skip.has(i) && fits(i)) queue.push(i); }); draw(); }
  function draw() {
    deck.replaceChildren(); var n = queue.length; $("left").textContent = n ? n + " to go" : "";
    if (!n) { deck.appendChild(el("p", "left", want.size ? "That's everyone for these topics. Change topics for more, or see who you starred in Everyone." : "That's everyone. See who you starred in Everyone.")); deck.style.minHeight = "0"; return; }
    [[1, queue[1]], [0, queue[0]]].forEach(function (ki) {
      var k = ki[0], i = ki[1]; if (i === undefined) return;
      var c = el("div", "swipe prof " + (k ? "back" : "top"));
      c.appendChild(el("span", "tag no", "SKIP")); c.appendChild(el("span", "tag yes", "INTERESTED")); c.appendChild(profile(people[i]));
      deck.appendChild(c); if (!k) { drag(c); post("view", { to: people[i].ref }); }
    });
    // as tall as its taller card, so neither hangs over the buttons
    deck.style.minHeight = Math.max.apply(null, [200].concat(Array.prototype.map.call(deck.children, function (c) { return c.offsetHeight + 12; }))) + "px";
  }
  function decide(k, c) {
    var i = queue[0]; if (i === undefined) return; c = c || deck.querySelector(".top"); hist.push(i);
    if (k) setKeen(i, true); else setSkip(i, true);
    if (c) { c.style.transition = "transform .25s ease, opacity .25s"; c.style.transform = "translateX(" + (k ? 140 : -140) + "%) rotate(" + (k ? 18 : -18) + "deg)"; c.style.opacity = "0"; }
    queue.shift(); setTimeout(draw, 200);
  }
  function drag(c) {
    var x0 = null, dx = 0, id = null, yes = c.querySelector(".yes"), no = c.querySelector(".no");
    c.addEventListener("pointerdown", function (e) { if (e.target.closest("a")) return; x0 = e.clientX; dx = 0; id = e.pointerId; c.setPointerCapture(id); c.style.transition = "none"; });
    c.addEventListener("pointermove", function (e) { if (x0 === null || e.pointerId !== id) return; dx = e.clientX - x0; c.style.transform = "translateX(" + dx + "px) rotate(" + dx / 20 + "deg)"; yes.style.opacity = Math.max(0, dx / 100); no.style.opacity = Math.max(0, -dx / 100); });
    function end() { if (x0 === null) return; x0 = null; if (Math.abs(dx) > 100) decide(dx > 0, c); else { c.style.transition = "transform .2s"; c.style.transform = ""; yes.style.opacity = no.style.opacity = 0; } }
    c.addEventListener("pointerup", end); c.addEventListener("pointercancel", end);
  }
  $("yes").addEventListener("click", function () { decide(true); });
  $("skip").addEventListener("click", function () { decide(false); });
  $("undo").addEventListener("click", function () { var i = hist.pop(); if (i === undefined) return; setKeen(i, false); setSkip(i, false); queue.unshift(i); draw(); });
  document.addEventListener("keydown", function (e) {
    if (mode !== "swipe" || dlg.open || $("main").hidden || (e.target.closest && e.target.closest("input,textarea"))) return;
    if (e.key === "ArrowRight") decide(true); else if (e.key === "ArrowLeft") decide(false);
  });

  // ---- modes: one at a time on phones, the list on wide screens; remembered
  function setMode(m) {
    mode = m; store("rooms:mode", m);
    Array.prototype.forEach.call(document.querySelectorAll(".modes button"), function (b) { b.setAttribute("aria-pressed", b.dataset.m === m); });
    $("swipe").classList.toggle("hide", m !== "swipe"); $("list").classList.toggle("hide", m !== "list"); $("graph").classList.toggle("hide", m !== "graph");
    if (m === "swipe") fill(); else if (m === "graph") graph(); else apply();
  }
  document.querySelector(".modes").addEventListener("click", function (e) { var b = e.target.closest("button"); if (b) setMode(b.dataset.m); });

  // ---- connections: you in the middle, the people you starred each other with around you, each line labelled with the
  // events you were both at. Only your own connections: never whom they matched with.
  var NS = "http://www.w3.org/2000/svg";
  function svg(tag, attrs, text) { var e = document.createElementNS(NS, tag); for (var k in attrs) e.setAttribute(k, attrs[k]); if (text != null) e.textContent = text; return e; }
  function short(s, n) { return s.length > n ? s.slice(0, n - 1) + "…" : s; }
  function graph() {
    var box = $("graphBox"), info = $("graphInfo");
    box.replaceChildren(); info.replaceChildren();
    if (!conns.length) { box.appendChild(el("p", "left", "No connections yet. Star people; when someone stars you back, they show up here.")); return; }
    var W = 360, H = 360, cx = W / 2, cy = H / 2, R = conns.length === 1 ? 110 : 130;
    var g = svg("svg", { viewBox: "0 0 " + W + " " + H, class: "graph", role: "img", "aria-label": "Your connections" });
    var pos = conns.map(function (c, i) { var a = -Math.PI / 2 + i * 2 * Math.PI / conns.length; return [cx + R * Math.cos(a), cy + R * Math.sin(a)]; });
    conns.forEach(function (c, i) {
      g.appendChild(svg("line", { x1: cx, y1: cy, x2: pos[i][0], y2: pos[i][1], class: "edge" }));
      var mx = (cx + pos[i][0]) / 2, my = (cy + pos[i][1]) / 2;
      var label = c.shared.length === 1 ? short(c.shared[0].title, 18) : c.shared.length + " events";
      if (conns.length <= 8) g.appendChild(svg("text", { x: mx, y: my - 4, class: "elabel" }, label));
    });
    g.appendChild(svg("circle", { cx: cx, cy: cy, r: 26, class: "me" }));
    g.appendChild(svg("text", { x: cx, y: cy + 5, class: "mel" }, "You"));
    conns.forEach(function (c, i) {
      var n = svg("g", { class: "node", tabindex: "0", role: "button", "aria-label": c.name });
      n.appendChild(svg("circle", { cx: pos[i][0], cy: pos[i][1], r: 20 }));
      n.appendChild(svg("text", { x: pos[i][0], y: pos[i][1] + 5, class: "ini" }, c.name.split(/\s+/).map(function (w) { return w[0]; }).join("").slice(0, 2).toUpperCase()));
      n.appendChild(svg("text", { x: pos[i][0], y: pos[i][1] + (pos[i][1] > cy ? 38 : -28), class: "nl" }, short(c.name, 16)));
      var pick = function () { show(c); Array.prototype.forEach.call(g.querySelectorAll(".node"), function (x) { x.classList.toggle("on", x === n); }); };
      n.addEventListener("click", pick); n.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(); } });
      g.appendChild(n);
    });
    box.appendChild(g);
    show(conns[0]); g.querySelector(".node").classList.add("on");
    function show(c) {
      info.replaceChildren(el("h2", null, c.name));
      if (c.links.length) { var ul = el("ul", "links"); c.links.forEach(function (l) { var li = el("li"), a = el("a", null, l.label); a.href = l.url; a.target = "_blank"; a.rel = "noopener noreferrer"; a.addEventListener("click", function () { post("go", { to: c.ref, link: l.label }); }); li.appendChild(a); ul.appendChild(li); }); info.appendChild(ul); }
      else info.appendChild(el("p", "n", "No links posted."));
      info.appendChild(el("p", "kv", "You were both at:"));
      var ev = el("ul", "links"); c.shared.forEach(function (r) { var li = el("li"), a = el("a", null, r.title + (r.heldOn ? " (" + r.heldOn + ")" : "")); a.href = "?e=" + encodeURIComponent(r.slug); li.appendChild(a); ev.appendChild(li); }); info.appendChild(ev);
    }
  }

  // ---- "good match?" for people they clicked through to last time
  function askRate(list) {
    var box = el("div", "ask"); box.appendChild(el("b", null, "You checked out " + (list.length === 1 ? "someone" : "a few people") + " last time.")); box.appendChild(document.createTextNode(" Good matches?"));
    list.forEach(function (i) {
      var q = el("div", "q", people[i].name + " ");
      [["Yes", true], ["No", false]].forEach(function (yn) { var b = el("button", null, yn[0]); b.type = "button"; b.addEventListener("click", function () { post("match", { to: people[i].ref, good: yn[1] }); q.textContent = "Thanks!"; }); q.appendChild(b); });
      box.appendChild(q);
    });
    $("ask").appendChild(box);
  }

  // ---- remove me: their profile goes from every page, at once
  $("removeMe").addEventListener("click", function () {
    if (!confirm("Remove your profile, links and everything your link recorded from every page? This can't be undone.")) return;
    fetch(API + "/v1/rooms/remove", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ p: CODE }) })
      .then(function (r) { if (!r.ok) throw 0; try { localStorage.removeItem("rooms:p"); } catch (e) {} $("removeMe").hidden = true; $("removed").hidden = false; $("hello").hidden = true; ME = null; })
      .catch(function () { alert("Couldn't remove you just now. Try again in a bit."); });
  });

  // ---- send in another event's chat
  var tsToken = "", tsLoaded = false;
  function mountTurnstile() {
    if (tsLoaded) return; tsLoaded = true;
    window.onRoomsTurnstile = function () {
      try { window.turnstile.render("#sendTs", { sitekey: SITEKEY, size: "flexible", appearance: "interaction-only", callback: function (t) { tsToken = t; }, "expired-callback": function () { tsToken = ""; } }); } catch (e) {}
    };
    var s = document.createElement("script"); s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=onRoomsTurnstile"; s.async = true; document.head.appendChild(s);
  }
  $("sendForm").addEventListener("focusin", mountTurnstile);
  var ERRORS = { bad_event: "Name the event.", bad_text: "Add the chat or the attendee list: a file, or paste it (at most 500,000 characters).", bad_url: "The event link should start with https://", not_allowed: "Tick the box if you're allowed to share it.", rate_limited: "That's a lot at once. Try again in an hour.",
    turnstile_failed: "Couldn't check you're a person. Try again.", too_large: "That file is too big (500,000 characters at most)." };
  $("sendForm").addEventListener("submit", function (e) {
    e.preventDefault(); $("sendErr").textContent = "";
    var f = $("evFile").files[0];
    var read = f ? (f.size > 600000 ? Promise.reject("too_large") : f.text()) : Promise.resolve($("evText").value);
    $("sendBtn").disabled = true;
    read.then(function (text) {
      var n = 0;
      return new Promise(function (done) { (function wait() { if (tsToken || n++ >= 40) return done(text); setTimeout(wait, 250); })(); });
    }).then(function (text) {
      if (!$("allowed").checked) throw "not_allowed";
      var b = { allowed: true, event: $("ev").value, url: $("evUrl").value.trim() || undefined, text: text, filename: f ? f.name : undefined, heldOn: $("evDate").value || undefined, website: $("website").value, turnstileToken: tsToken || undefined };
      if (CODE && ME) b.p = CODE; else b.sender = $("evName").value || undefined;
      return fetch(API + "/v1/rooms/transcripts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b) });
    }).then(function (r) {
      return r.json().then(function (j) { if (!r.ok) throw j.error || "x"; $("sendForm").hidden = true; $("sent").hidden = false; });
    }).catch(function (err) {
      $("sendErr").textContent = ERRORS[err] || "Couldn't send it. Try again in a bit."; tsToken = "";
      try { window.turnstile && window.turnstile.reset(); } catch (x) {}
    }).then(function () { $("sendBtn").disabled = false; });
  });
})();
