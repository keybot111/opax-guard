const $ = (id) => document.getElementById(id);
const log = $("chatlog");

function addMsg(who, text) {
  const div = document.createElement("div");
  div.className = "msg " + who;
  div.textContent = (who === "user" ? "Kamu: " : "OPAX: ") + text;
  log.appendChild(div);
  log.scrollTop = log.scrollHeight;
}

async function refresh() {
  try {
    const r = await fetch("/api/status");
    const s = await r.json();
    if (s.market) {
      $("spot").textContent = s.market.spot.toFixed(4) + " oUSDT";
      $("twap").textContent = "TWAP " + s.market.twap.toFixed(4) + " oUSDT · dev " + s.market.deviationBps.toFixed(0) + " bps";
      $("signal").textContent = s.market.action;
      $("signal").className = "big sig-" + s.market.action;
      $("reason").textContent = s.market.reason;
    } else {
      $("spot").textContent = "pool belum live";
      $("signal").textContent = "—";
    }
    if (s.vaultState) {
      const v = s.vaultState;
      $("value").textContent = v.value.toFixed(2) + " oUSDT";
      $("balances").textContent = v.whskBalance.toFixed(2) + " WHSK + " + v.ousdtBalance.toFixed(2) + " oUSDT" + (v.paused ? " · PAUSED" : "");
      $("caps").textContent = v.maxTradeWhsk + " / hari " + v.dailyCapWhsk + " WHSK";
      $("spent").textContent = "Terpakai hari ini: " + v.spentWhskToday.toFixed(2) + " WHSK · " + v.spentOusdtToday.toFixed(2) + " oUSDT";
    } else {
      $("value").textContent = "vault belum live";
    }
    $("vaultAddr").textContent = s.vault || "—";
    $("poolAddr").textContent = s.pool || "—";
    const tb = document.querySelector("#trades tbody");
    tb.innerHTML = "";
    for (const t of s.trades || []) {
      const tr = document.createElement("tr");
      const tx = t.txHash ? `<a href="https://testnet-explorer.hskchain.net/tx/${t.txHash}" target="_blank" rel="noopener">${t.txHash.slice(0, 10)}…</a>` : "—";
      tr.innerHTML = `<td>${new Date(t.time).toLocaleString("id-ID")}</td><td>${t.action}</td><td>${t.spot ? t.spot.toFixed(4) : "—"}</td><td>${t.deviationBps ? t.deviationBps.toFixed(0) + " bps" : "—"}</td><td>${t.status}</td><td>${tx}</td>`;
      tb.appendChild(tr);
    }
  } catch (e) {
    console.error(e);
  }
}

async function sendChat() {
  const input = $("chatinput");
  const text = input.value.trim();
  if (!text) return;
  addMsg("user", text);
  input.value = "";
  try {
    const r = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) });
    const j = await r.json();
    addMsg("opax", j.reply || j.error || "(tidak ada balasan)");
  } catch (e) {
    addMsg("opax", "Gagal menghubungi server: " + e.message);
  }
  refresh();
}

$("chatsend").addEventListener("click", sendChat);
$("chatinput").addEventListener("keydown", (e) => { if (e.key === "Enter") sendChat(); });

$("btnParams").addEventListener("click", async () => {
  const maxTradeWhsk = Number($("inpTrade").value);
  const dailyCapWhsk = Number($("inpDaily").value);
  $("paramsMsg").textContent = "Mengirim ke vault…";
  try {
    const r = await fetch("/api/params", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ maxTradeWhsk, dailyCapWhsk }) });
    const j = await r.json();
    $("paramsMsg").textContent = j.ok ? "Tersimpan on-chain. Tx: " + j.tx.slice(0, 18) + "…" : "Gagal: " + (j.error || "unknown");
  } catch (e) {
    $("paramsMsg").textContent = "Gagal: " + e.message;
  }
  refresh();
});

addMsg("opax", "Halo, saya OPAX Guard (opax11.ai). Ketik 'status' untuk melihat posisi, atau 'ubah ukuran trade jadi 1' untuk mengubah parameter.");
refresh();
setInterval(refresh, 30000);
