// Regarder avec ses amis : liste d'amis, salon, lecture synchronisée, discussion et vocal.
// Chargé après app.js, dont il utilise les fonctions. Les messages passent par src-tauri/src/link.rs.
// Celui qui crée le salon en est l'hôte : tous lui envoient leurs messages, il les redistribue.
// Le « pilote » est la dernière personne à avoir touché à la lecture : les autres se calent sur lui.

const circle = { name: "", friends: [], pinned: false, ...JSON.parse(localStorage.getItem("circle") ?? "{}") };
const saveCircle = () => localStorage.setItem("circle", JSON.stringify(circle));
let me = null; // code ami de cette app, une fois la liaison démarrée
const online = new Set();
const asking = new Map(); // demandes d'amis reçues : code → nom
const invites = new Map(); // invitations reçues : code de l'hôte → { room, name }
let room = null;
let panel = "closed";
let unread = 0;

const friend = (id) => circle.friends.find((f) => f.id === id);
const clean = (text, length = 24) => (typeof text === "string" ? text.replace(/\s+/g, " ").trim().slice(0, length) : "");
const post = (id, message) => invoke("link_send", { id, text: JSON.stringify(message) }).catch(() => false);
const sendFriends = () => invoke("link_friends", { ids: circle.friends.map((f) => f.id) });

/* Amis */
async function startLink() {
  if (me || !circle.name) return;
  try {
    me = await invoke("link_start");
    await sendFriends();
  } catch (error) {
    console.error("link_start", error);
    return notify("Impossible de préparer la liaison avec tes amis. Regarde ta connexion internet.");
  }
  draw();
  reach();
}
/** Essaie de joindre les amis absents. Un ami qui ouvre son app nous joint aussi de son côté. */
function reach() {
  if (me) for (const { id } of circle.friends) if (!online.has(id)) invoke("link_connect", { id }).catch(() => {});
}
setInterval(reach, 60000);

async function addFriend(code) {
  const id = code.trim().toLowerCase();
  if (id === me) return notify("C'est ton propre code : envoie-le à ton ami, et colle ici le sien.");
  if (!/^[0-9a-f]{64}$/.test(id)) return notify("Ce code n'est pas complet. Demande à ton ami de le copier avec le bouton.");
  if (friend(id)?.ok) return notify(`${friend(id).name} est déjà dans tes amis.`);
  if (asking.has(id)) return acceptFriend(id);
  if (!friend(id)) circle.friends.push({ id, name: "", ok: false });
  saveCircle();
  await sendFriends();
  if (online.has(id)) post(id, { t: "ask", name: circle.name });
  else reach();
  $("friend-code").value = "";
  draw();
}
async function acceptFriend(id) {
  const known = friend(id);
  const name = asking.get(id) || known?.name || "Ami";
  if (known) Object.assign(known, { name, ok: true });
  else circle.friends.push({ id, name, ok: true });
  asking.delete(id);
  saveCircle();
  await sendFriends();
  post(id, { t: "yes", name: circle.name });
  draw();
}
async function removeFriend(id) {
  circle.friends = circle.friends.filter((f) => f.id !== id);
  online.delete(id);
  invites.delete(id);
  saveCircle();
  await sendFriends();
  draw();
}

function linked({ kind, from, friend: trusted, text }) {
  if (kind === "online") {
    online.add(from);
    const known = friend(from);
    if (known) post(from, { t: known.ok ? "hi" : "ask", name: circle.name });
    return draw();
  }
  if (kind === "offline") {
    online.delete(from);
    asking.delete(from);
    invites.delete(from);
    if (room?.host === from) closeRoom("L'hôte est parti : le salon est fermé.");
    else if (room?.host === me) hostLeave(from);
    return draw();
  }
  let message;
  try {
    message = JSON.parse(text);
  } catch {
    return;
  }
  if (!message || typeof message !== "object") return;
  const known = friend(from);
  const name = clean(message.name);
  if (message.t === "ask") {
    // Chacun a ajouté l'autre, ou l'ami avait perdu sa liste : pas besoin de redemander.
    if (known) {
      asking.set(from, name);
      return acceptFriend(from);
    }
    asking.set(from, name || "Quelqu'un");
    return attract();
  }
  if (!trusted || !known) return;
  if (message.t === "yes" && !known.ok) {
    Object.assign(known, { ok: true, name: name || "Ami" });
    saveCircle();
    notify(`${known.name} a accepté ta demande.`);
    return draw();
  }
  if (!known.ok) return;
  if (message.t === "hi") {
    if (name && name !== known.name) {
      known.name = name;
      saveCircle();
    }
    return draw();
  }
  if (message.t === "invite") {
    invites.set(from, { room: String(message.room), name: known.name });
    return attract();
  }
  if (message.t === "uninvite") {
    invites.delete(from);
    return draw();
  }
  if (message.t === "welcome" && room?.waiting && room.host === from && message.room === room.id) room.waiting = false;
  if (room?.host === me) hostReceive(from, message);
  else if (room?.host === from) receive(message);
}

/* Salon, côté hôte */
function createRoom() {
  if (room) return;
  room = { id: crypto.randomUUID(), host: me, members: [], invited: new Set(), ...blankRoom() };
  room.members.push({ id: me, name: circle.name, voice: false, muted: false });
  system("Salon créé. Invite tes amis, puis ouvre un service : il se lance pour tout le monde.");
  draw();
}
const blankRoom = () => ({ play: null, away: false, arrived: false, offset: 0, best: Infinity });
function invite(id) {
  createRoom();
  room.invited.add(id);
  post(id, { t: "invite", room: room.id });
  draw();
}
function broadcast(message, except) {
  const text = JSON.stringify(message);
  for (const { id } of room.members) if (id !== me && id !== except) invoke("link_send", { id, text }).catch(() => {});
  receive(message);
}
const shareMembers = () => broadcast({ t: "members", members: room.members });
function hostLeave(id) {
  const member = room.members.find((m) => m.id === id);
  if (!member) return;
  room.members = room.members.filter((m) => m !== member);
  if (room.play?.by === id) room.play.by = me; // l'hôte reprend la main
  broadcast({ t: "note", text: `${member.name} est parti(e).` });
  shareMembers();
}
const IMAGE = /^data:image\/(gif|png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
function hostReceive(from, message) {
  const member = room.members.find((m) => m.id === from);
  if (message.t === "ping") return post(from, { t: "pong", sent: message.sent, now: Date.now() });
  if (message.t === "join") {
    if (message.room !== room.id || !room.invited.has(from) || member || room.members.length >= 8) return;
    const name = friend(from).name;
    room.members.push({ id: from, name, voice: false, muted: false });
    post(from, { t: "welcome", room: room.id, play: room.play });
    shareMembers();
    return broadcast({ t: "note", text: `${name} a rejoint le salon.` });
  }
  if (!member) return;
  if (message.t === "leave") return hostLeave(from);
  if (message.t === "say") {
    const text = typeof message.text === "string" ? message.text.trim().slice(0, 1000) : "";
    const image = typeof message.image === "string" && IMAGE.test(message.image) ? message.image : undefined;
    if (text || image) broadcast({ t: "say", from, text, image });
  } else if (message.t === "voice") {
    Object.assign(member, { voice: !!message.on, muted: !!message.muted });
    shareMembers();
  } else if (message.t === "play") {
    if (!byId(message.id) || typeof message.url !== "string") return;
    if (!message.claim && room.play && room.play.by !== from) return; // il n'est plus le pilote
    const { id, url, video, at, claim } = message;
    broadcast({ t: "play", by: from, id, url, video, at, claim: !!claim });
  } else if (message.t === "rtc") {
    if (message.to === me) receive({ t: "rtc", from, sdp: message.sdp });
    else if (room.members.some((m) => m.id === message.to)) post(message.to, { t: "rtc", from, sdp: message.sdp });
  }
}

/* Salon, côté invité */
function joinRoom(host) {
  const invitation = invites.get(host);
  if (!invitation) return;
  leaveRoom();
  invites.delete(host);
  room = { id: invitation.room, host, waiting: true, members: [], invited: new Set(), ...blankRoom() };
  post(host, { t: "join", room: room.id });
  for (let i = 0; i < 4; i++) setTimeout(ping, i * 300);
  const mine = room;
  setTimeout(() => room === mine && room.waiting && closeRoom("Ce salon n'existe plus."), 8000);
  draw();
}
const toHost = (message) => room && (room.host === me ? hostReceive(me, message) : post(room.host, message));
function leaveRoom() {
  if (!room) return;
  if (room.host === me) {
    for (const id of room.invited) post(id, { t: "uninvite" });
    for (const { id } of room.members) if (id !== me) post(id, { t: "closed" });
  } else toHost({ t: "leave" });
  closeRoom();
}
function closeRoom(reason) {
  if (!room) return;
  stopVoice();
  if (active) invoke("player_apply", { id: active, order: { rate: 1 } }).catch(() => {});
  room = null;
  $("talk").replaceChildren();
  if (reason) notify(reason);
  draw();
}
/** Messages venus de l'hôte, ou de soi-même quand on l'est. */
function receive(message) {
  const name = (id) => room.members.find((m) => m.id === id)?.name ?? "Quelqu'un";
  if (message.t === "welcome") {
    if (message.play) play({ ...message.play, claim: true });
    draw();
  } else if (message.t === "members" && Array.isArray(message.members)) {
    room.members = message.members.slice(0, 8).map((m) => ({ id: String(m.id), name: clean(m.name) || "Ami", voice: !!m.voice, muted: !!m.muted }));
    arrangeVoice();
    draw();
  } else if (message.t === "note") system(clean(message.text, 80));
  else if (message.t === "say") say(message.from, name(message.from), message.text, message.image);
  else if (message.t === "play") play(message);
  else if (message.t === "rtc") hear(message.from, message.sdp).catch((error) => console.warn("vocal", error));
  else if (message.t === "closed") closeRoom("L'hôte a fermé le salon.");
  else if (message.t === "pong") {
    const trip = Date.now() - message.sent;
    if (!(trip >= 0) || !Number.isFinite(message.now) || trip > room.best) return;
    room.best = trip;
    room.offset = message.now + trip / 2 - Date.now();
  }
}

/* Lecture synchronisée */
const ping = () => room && room.host !== me && post(room.host, { t: "ping", sent: Date.now() });
setInterval(() => {
  if (room) room.best += 5; // une vieille mesure finit par être remplacée
  ping();
}, 10000);
const hostNow = () => Date.now() + (room?.offset ?? 0);
/** Deux adresses de la même vidéo peuvent différer : suivi, recommandation, position… */
function pageKey(id, address) {
  let url;
  try {
    url = new URL(address);
  } catch {
    return "";
  }
  const path = url.pathname.replace(/\/+$/, "");
  const query = id === "youtube" ? (url.searchParams.get("v") ?? url.searchParams.get("search_query")) : id === "netflix" ? url.searchParams.get("jbv") : /search|recherche/.test(path) ? url.search : "";
  return `${id} ${path} ${query ?? ""}`;
}
function play(message) {
  const before = room.play;
  const number = (n) => Number.isFinite(n) && n >= 0;
  const video = message.video && number(message.video.time) && number(message.video.rate) ? { time: message.video.time, rate: message.video.rate, paused: !!message.video.paused } : null;
  room.play = { by: message.by, id: message.id, url: message.url, video, at: number(message.at) ? message.at : hostNow() };
  if (message.by === me) {
    room.away = false;
    return drawPlay();
  }
  if (message.claim) room.away = false;
  const key = pageKey(message.id, message.url);
  if (!before || pageKey(before.id, before.url) !== key || message.claim) follow();
  drawPlay();
}
/** Ouvre la page du pilote, si on n'y est pas déjà. */
async function follow() {
  const { id, url } = room.play;
  if (room.away || !byId(id)) return;
  const key = pageKey(id, url);
  if (active === id && (room.key === key || room.ordered === key)) return;
  room.ordered = key;
  room.following = id;
  room.arrived = false;
  await adblockReady;
  if (room?.ordered === key) await run("open_page", { id, url });
}
function rejoin() {
  room.away = false;
  room.ordered = room.key = null;
  follow();
}

let beating = false;
async function beat() {
  if (!room || room.waiting || beating) return;
  const id = active;
  if (!id) {
    // Retour à l'accueil : la lecture des autres continue sans nous, jusqu'à ce que quelqu'un choisisse autre chose.
    if (room.service && room.following !== room.service) {
      if (room.play?.by !== me) room.away = true;
      room.service = room.key = null;
      drawPlay();
    }
    return;
  }
  beating = true;
  const now = await invoke("player_state", { id }).catch(() => null);
  const time = hostNow();
  beating = false;
  if (!now?.url || !room || id !== active) return;
  const key = pageKey(id, now.url);
  let claim = false;
  if (room.service !== id) {
    claim = room.following !== id; // ouvert par la personne, pas par nous
    room.service = id;
    room.acts = now.acts;
  } else if (now.acts > room.acts) claim = true;
  room.acts = now.acts;
  const { play: current } = room;
  const mine = current?.by === me;
  const there = !!current && key === pageKey(current.id, current.url);
  // Une connexion, un choix de profil… : tant qu'on n'est pas arrivé sur la page des autres, rien n'est imposé.
  if (!mine && room.key && room.key !== key && room.arrived) claim = true;
  if (!mine && room.following === id && !room.arrived && !there) claim = false;
  room.key = key;
  if (there) {
    room.arrived = true;
    room.following = null;
  }
  if (claim) {
    room.following = null;
    room.arrived = true;
  }
  const seen = now.video && !now.video.ad && !now.video.live ? now.video : null;
  if (mine || claim || !current) {
    room.stuck = seen && !seen.ready && !seen.paused ? (room.stuck ?? 0) + 1 : 0;
    const video = seen && { time: seen.time, rate: seen.rate, paused: seen.paused || seen.ended || room.stuck > 3 };
    const last = mine && !claim ? room.sent : null;
    const same = last && last.key === key && !last.video === !video && (!video || (last.video.paused === video.paused && last.video.rate === video.rate && Math.abs(expected(last, time) - video.time) < 0.3));
    if (same && time - last.at < 3000) return;
    room.sent = { key, video, at: time };
    toHost({ t: "play", id, url: now.url, video, at: time, claim: claim || !current });
  } else if (there && seen && current.video) settle(id, seen, current, time);
}
const expected = ({ video, at }, now) => video.time + (video.paused ? 0 : (Math.max(0, now - at) / 1000) * video.rate);
/** Cale notre vidéo sur celle du pilote : un petit écart se rattrape en accélérant à peine, un grand en sautant. */
function settle(id, video, current, now) {
  const wanted = current.video;
  const gap = video.time - expected(current, now);
  const order = {};
  if (video.paused !== wanted.paused && !(video.ended && !wanted.paused)) order.paused = wanted.paused;
  const far = Math.abs(gap) > (wanted.paused ? 0.3 : 1.2);
  if (far && video.ready && performance.now() - (room.jumped ?? -1e9) > 2500) {
    order.time = Math.max(0, expected(current, now) + (wanted.paused ? 0 : 0.25));
    room.jumped = performance.now();
  }
  const rate = wanted.paused || far || Math.abs(gap) < (room.pushing ? 0.03 : 0.1) ? wanted.rate : wanted.rate * (gap > 0 ? 0.95 : 1.05);
  room.pushing = rate !== wanted.rate;
  if (rate !== room.rate || video.rate !== wanted.rate) order.rate = room.rate = rate;
  if (Object.keys(order).length) invoke("player_apply", { id, order }).catch(() => {});
}
setInterval(beat, 500);

/* Discussion */
function line(kind, ...parts) {
  const talk = $("talk");
  const low = talk.scrollHeight - talk.scrollTop - talk.clientHeight < 60;
  const item = document.createElement("div");
  item.className = `message ${kind}`;
  item.append(...parts);
  talk.append(item);
  while (talk.children.length > 300) talk.firstChild.remove();
  if (low) talk.scrollTop = talk.scrollHeight;
  return { item, low };
}
const system = (text) => line("note", text);
function say(id, name, text, image) {
  const words = typeof text === "string" ? text.slice(0, 1000) : "";
  const body = document.createElement("div");
  body.className = "bubble";
  if (words) body.append(words); // jamais en HTML
  if (/^(\p{Extended_Pictographic}|\p{Emoji_Component}){1,12}$/u.test(words) && /\p{Extended_Pictographic}/u.test(words)) body.classList.add("big");
  const mine = id === me;
  const last = $("talk").lastElementChild;
  const author = document.createElement("b");
  author.textContent = name;
  author.style.setProperty("--who", hue(id));
  const { item, low } = line(mine ? "mine" : "theirs", ...(mine || last?.dataset.from === id ? [] : [author]), body);
  item.dataset.from = id;
  if (typeof image === "string" && IMAGE.test(image)) {
    const picture = new Image();
    picture.alt = `Image de ${name}`;
    picture.onload = () => low && ($("talk").scrollTop = $("talk").scrollHeight);
    picture.src = image;
    body.append(picture);
  }
  if (!mine && panel === "closed") {
    unread++;
    drawBadge();
  }
}
$("say").onsubmit = (e) => {
  e.preventDefault();
  const text = $("words").value.trim();
  if (text) toHost({ t: "say", text });
  $("words").value = "";
  $("emojis").hidden = true;
};
async function sendImage(file) {
  if (!file || !/^image\/(gif|png|jpeg|webp)$/.test(file.type)) return notify("Choisis un GIF ou une image.");
  if (file.size > 8e6) return notify("Cette image est trop lourde : 8 Mo au maximum.");
  const reader = new FileReader();
  reader.onload = () => toHost({ t: "say", image: reader.result });
  reader.readAsDataURL(file);
}
$("gif").onclick = () => $("gif-file").click();
$("gif-file").onchange = (e) => {
  sendImage(e.target.files[0]);
  e.target.value = "";
};
$("words").onpaste = (e) => {
  const file = [...e.clipboardData.files].find((f) => f.type.startsWith("image/"));
  if (!file) return;
  e.preventDefault();
  sendImage(file);
};
const EMOJIS = [..."😀😂🤣😅😊😍🥰😘😎🤩🥳😏🙄😬😴🤯😱😭😢🥺😡🤬🤔🤨🫣🤭🤫😈💀👻🤡👀🙈👍👎👏🙌🙏🤝💪🫶🔥💯✨🎉🍿🍕🍺🥤🎬📺🎵🚀⚡💥💔💖💙💚💜🖤"];
$("emojis").append(...EMOJIS.map((emoji) => {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = emoji;
  button.onclick = () => {
    $("words").setRangeText(emoji, $("words").selectionStart, $("words").selectionEnd, "end");
    $("words").focus();
  };
  return button;
}));
$("emoji").onclick = () => ($("emojis").hidden = !$("emojis").hidden);

/* Vocal : une liaison WebRTC directe avec chaque personne du vocal */
let voice = null; // { stream, muted, calls: Map(code → { link, audio, meter }), context }
async function startVoice() {
  $("vocal").disabled = true;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    if (!room) return stream.getTracks().forEach((track) => track.stop());
    voice = { stream, muted: false, calls: new Map(), context: new AudioContext() };
    voice.meter = meter(stream);
    toHost({ t: "voice", on: true, muted: false });
  } catch (error) {
    console.warn("micro", error);
    notify(error.name === "NotFoundError" ? "Aucun micro trouvé sur ce PC." : "Le micro est bloqué. Autorise-le dans Windows : Paramètres, Confidentialité, Microphone.");
  } finally {
    $("vocal").disabled = false;
    draw();
  }
}
function stopVoice() {
  if (!voice) return;
  for (const id of [...voice.calls.keys()]) hangUp(id);
  voice.stream.getTracks().forEach((track) => track.stop());
  voice.context.close();
  voice = null;
}
function hangUp(id) {
  const call = voice?.calls.get(id);
  if (!call) return;
  voice.calls.delete(id);
  call.link.close();
  if (call.audio) call.audio.srcObject = null;
}
function meter(stream) {
  const analyser = voice.context.createAnalyser();
  analyser.fftSize = 512;
  voice.context.createMediaStreamSource(stream).connect(analyser);
  const wave = new Float32Array(512);
  return () => {
    analyser.getFloatTimeDomainData(wave);
    return Math.hypot(...wave) / Math.sqrt(512) > 0.012;
  };
}
function call(id) {
  hangUp(id);
  const link = new RTCPeerConnection({ iceServers: [{ urls: ["stun:stun.l.google.com:19302", "stun:stun.cloudflare.com:3478"] }] });
  const entry = { link };
  voice.calls.set(id, entry);
  for (const track of voice.stream.getTracks()) link.addTrack(track, voice.stream);
  link.ontrack = ({ streams: [stream] }) => {
    if (!voice) return;
    entry.audio = Object.assign(new Audio(), { srcObject: stream });
    entry.audio.play().catch(() => {});
    entry.meter = meter(stream);
  };
  link.onconnectionstatechange = () => {
    if (link.connectionState !== "failed" || voice?.calls.get(id) !== entry) return;
    const who = room?.members.find((m) => m.id === id)?.name ?? "cette personne";
    system(`Vocal impossible avec ${who} : vos connexions internet refusent la liaison directe.`);
  };
  return link;
}
/** Une description complète, avec toutes les adresses trouvées : un seul message suffit. */
async function describe(link, description) {
  await link.setLocalDescription(description);
  if (link.iceGatheringState !== "complete") {
    await new Promise((done) => {
      link.addEventListener("icegatheringstatechange", () => link.iceGatheringState === "complete" && done());
      setTimeout(done, 2500);
    });
  }
  return link.localDescription.toJSON();
}
async function arrangeVoice() {
  if (!voice) return;
  const others = new Set(room.members.filter((m) => m.voice && m.id !== me).map((m) => m.id));
  for (const id of voice.calls.keys()) if (!others.has(id)) hangUp(id);
  if (!room.members.find((m) => m.id === me)?.voice) return;
  // Le plus petit code appelle : jamais deux appels croisés.
  for (const id of others) {
    if (voice.calls.has(id) || me > id) continue;
    const link = call(id);
    toHost({ t: "rtc", to: id, sdp: await describe(link, await link.createOffer()) });
    if (!voice) return;
  }
}
async function hear(id, sdp) {
  if (!voice || !["offer", "answer"].includes(sdp?.type)) return;
  if (sdp.type === "answer") return voice.calls.get(id)?.link.setRemoteDescription(sdp);
  const link = call(id);
  await link.setRemoteDescription(sdp);
  toHost({ t: "rtc", to: id, sdp: await describe(link, await link.createAnswer()) });
}
setInterval(() => {
  if (!voice) return;
  for (const item of $("members").children) {
    const { id } = item.dataset;
    const talking = id === me ? !voice.muted && voice.meter?.() : voice.calls.get(id)?.meter?.();
    item.classList.toggle("talking", !!talking);
  }
}, 150);
$("vocal").onclick = () => {
  if (!voice) return startVoice();
  stopVoice();
  toHost({ t: "voice", on: false });
  draw();
};
$("vocal-mute").onclick = () => {
  voice.muted = !voice.muted;
  for (const track of voice.stream.getAudioTracks()) track.enabled = !voice.muted;
  toHost({ t: "voice", on: true, muted: voice.muted });
  draw();
};

/* Affichage */
const hue = (id) => parseInt(id.slice(0, 4), 16) % 360;
function avatar({ id, name }) {
  const face = document.createElement("i");
  face.className = "face";
  face.style.setProperty("--who", hue(id));
  face.textContent = [...(name || "?")][0].toUpperCase();
  return face;
}
function row(person, note, ...buttons) {
  const item = document.createElement("div");
  item.className = "person";
  const words = document.createElement("span");
  const [name, small] = [document.createElement("strong"), document.createElement("small")];
  name.textContent = person.name || `${person.id.slice(0, 8)}…`;
  small.textContent = note;
  words.append(name, small);
  item.append(avatar(person), words, ...buttons);
  return item;
}
function button(text, action, cls = "secondary") {
  const item = Object.assign(document.createElement("button"), { className: cls, onclick: action });
  if (cls === "icon") {
    item.innerHTML = icon("close");
    item.title = item.ariaLabel = text;
  } else item.textContent = text;
  return item;
}
function drawBadge() {
  const count = unread + asking.size + invites.size;
  $("friends-badge").hidden = !count;
  $("friends-badge").textContent = count > 9 ? "9+" : count;
  $("friends").classList.toggle("on", !!room);
}
function drawPlay() {
  const current = room?.play;
  const service = byId(current?.id);
  $("now").hidden = !service;
  if (!service) return;
  const by = current.by === me ? "toi" : (room.members.find((m) => m.id === current.by)?.name ?? "?");
  $("now-logo").innerHTML = logo(service.id);
  paint($("now"), service);
  $("now-text").textContent = `${service.name}, choisi par ${by}`;
  $("now-join").hidden = !room.away;
}
function draw() {
  drawBadge();
  const named = !!circle.name;
  $("who").hidden = named;
  $("circle").hidden = !named || (!!room && !$("room").classList.contains("inviting"));
  $("salon").hidden = !room;
  $("room-title").textContent = !room ? "Regarder avec tes amis" : room.host === me ? "Ton salon" : `Salon de ${friend(room.host)?.name ?? "ton ami"}`;
  $("cards").replaceChildren(
    ...[...invites].map(([id, { name }]) => row({ id, name }, "t'invite à regarder avec lui ou elle", button("Rejoindre", () => joinRoom(id), "primary"), button("Refuser", () => (invites.delete(id), draw()), "icon"))),
    ...[...asking].map(([id, name]) => row({ id, name }, "veut t'ajouter en ami", button("Accepter", () => acceptFriend(id), "primary"), button("Refuser", () => (asking.delete(id), draw()), "icon"))),
  );
  const sorted = [...circle.friends].sort((a, b) => online.has(b.id) - online.has(a.id));
  $("friend-list").replaceChildren(...sorted.map((f) => {
    const here = online.has(f.id);
    const inside = room?.members.some((m) => m.id === f.id);
    const note = !f.ok ? "Demande envoyée" : inside ? "Dans le salon" : here ? "En ligne" : "Hors ligne";
    const ask = f.ok && here && !inside && (!room || room.host === me) ? [button(room?.invited.has(f.id) ? "Réinviter" : "Inviter", () => invite(f.id), "primary")] : [];
    const item = row(f, note, ...ask, button("Retirer de mes amis", () => removeFriend(f.id), "icon"));
    item.classList.toggle("online", here && f.ok);
    return item;
  }));
  $("no-friends").hidden = !!circle.friends.length;
  $("my-code").disabled = !me;
  $("members").replaceChildren(...(room?.members ?? []).map((m) => {
    const item = document.createElement("div");
    item.className = "member";
    item.dataset.id = m.id;
    item.classList.toggle("voice", m.voice);
    item.classList.toggle("muted", m.muted);
    const name = document.createElement("span");
    name.textContent = m.id === me ? "Toi" : m.name;
    item.append(avatar(m), name);
    item.title = m.voice ? (m.muted ? `${m.name} : micro coupé` : `${m.name} est en vocal`) : m.name;
    return item;
  }));
  $("vocal").textContent = voice ? "Raccrocher" : "Vocal";
  $("vocal-mute").hidden = !voice;
  $("vocal-mute").ariaPressed = !!voice?.muted;
  $("vocal-mute").title = voice?.muted ? "Réactiver le micro" : "Couper le micro";
  $("room-invite").hidden = room?.host !== me;
  $("pinned").checked = circle.pinned;
  drawPlay();
}
function setPanel(open) {
  panel = !open ? "closed" : circle.pinned ? "pinned" : "open";
  $("room").hidden = !open;
  document.body.classList.toggle("with-room", open);
  $("friends").ariaPressed = open;
  if (open) unread = 0;
  draw();
  if (open) $("talk").scrollTop = $("talk").scrollHeight;
  return run("set_panel", { panel });
}
/** Une demande ou une invitation : le volet s'ouvre, car un service couvre le reste de la fenêtre. */
function attract() {
  if (panel === "closed") setPanel(true);
  else draw();
}
$("friends").onclick = () => setPanel(panel === "closed");
$("room-close").onclick = () => setPanel(false);
$("room-leave").onclick = leaveRoom;
$("room-invite").onclick = () => {
  $("room").classList.toggle("inviting");
  draw();
};
$("new-room").onclick = () => {
  $("room").classList.remove("inviting");
  createRoom();
};
$("now-join").onclick = rejoin;
$("pinned").onchange = (e) => {
  circle.pinned = e.target.checked;
  saveCircle();
  setPanel(true);
};
$("who").onsubmit = (e) => {
  e.preventDefault();
  const name = clean($("nickname").value);
  if (!name) return $("nickname").focus();
  circle.name = name;
  saveCircle();
  draw();
  startLink();
};
$("add-friend").onsubmit = (e) => {
  e.preventDefault();
  addFriend($("friend-code").value);
};
$("my-code").onclick = async () => {
  await navigator.clipboard.writeText(me);
  $("my-code").textContent = "Code copié";
  setTimeout(() => ($("my-code").textContent = "Copier mon code"), 2500);
};
// Plein écran : la barre de titre est cachée, le volet prend toute la hauteur.
addEventListener("resize", () => document.body.classList.toggle("full", innerHeight >= screen.height));
addEventListener("beforeunload", leaveRoom);

listen("link", (e) => linked(e.payload)).then(startLink);
draw();
