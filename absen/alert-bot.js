const https = require('https');

const SUPABASE_URL = process.env.SUPABASE_URL || "https://atibhgbpdxvjngqdiklg.supabase.co";
const SUPABASE_KEY = process.env.SUPABASE_KEY || process.env.SUPABASE_ANON_KEY || "";

function requestJson(method, url, headers = {}, body = null) {
    return new Promise((resolve, reject) => {
        const urlObj = new URL(url);
        const payloadStr = body ? JSON.stringify(body) : null;
        const reqHeaders = { ...headers };

        if (payloadStr) {
            reqHeaders['Content-Type'] = 'application/json';
            reqHeaders['Content-Length'] = Buffer.byteLength(payloadStr);
        }

        const options = {
            hostname: urlObj.hostname,
            path: urlObj.pathname + urlObj.search,
            method,
            headers: reqHeaders
        };

        const req = https.request(options, (res) => {
            let data = '';
            res.on('data', (chunk) => { data += chunk; });
            res.on('end', () => {
                if (res.statusCode && (res.statusCode < 200 || res.statusCode >= 300)) {
                    return reject(new Error(`HTTP ${res.statusCode}: ${data}`));
                }
                if (!data) return resolve(null);
                try {
                    resolve(JSON.parse(data));
                } catch (err) {
                    reject(err);
                }
            });
        });

        req.on('error', reject);
        if (payloadStr) req.write(payloadStr);
        req.end();
    });
}

function getSupabaseHeaders() {
    if (!SUPABASE_KEY) {
        throw new Error("SUPABASE_KEY atau SUPABASE_ANON_KEY belum diatur di environment/secrets.");
    }
    return {
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${SUPABASE_KEY}`,
        'Content-Type': 'application/json'
    };
}

async function getWebhookFromSupabase(keyName) {
    const endpoint = `${SUPABASE_URL}/rest/v1/app_webhooks?key_name=eq.${encodeURIComponent(keyName)}&select=url&limit=1`;
    const rows = await requestJson('GET', endpoint, getSupabaseHeaders());
    return Array.isArray(rows) && rows.length > 0 ? rows[0].url : null;
}

async function acquireLock(lockKey) {
    const endpoint = `${SUPABASE_URL}/rest/v1/alert_locks`;
    try {
        await requestJson('POST', endpoint, {
            ...getSupabaseHeaders(),
            Prefer: 'return=minimal'
        }, { lock_key: lockKey });
        return true;
    } catch (err) {
        // Jika sudah ada baris dengan lock_key yang sama (HTTP 409 conflict), berarti sudah terkirim
        if (String(err.message).includes('HTTP 409')) {
            return false;
        }
        throw err;
    }
}

function kirimDiscord(url, payload) {
    return new Promise((resolve, reject) => {
        if (!url) {
            console.error("Gagal mengirim ke Discord: URL Webhook kosong!");
            return resolve(null);
        }

        const data = JSON.stringify(payload);
        const urlObj = new URL(url);
        const options = {
            hostname: urlObj.hostname,
            path: urlObj.pathname + urlObj.search,
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(data)
            }
        };

        const req = https.request(options, (res) => {
            let responseBody = '';
            res.on('data', (chunk) => { responseBody += chunk; });
            res.on('end', () => {
                if (res.statusCode && (res.statusCode < 200 || res.statusCode >= 300)) {
                    return reject(new Error(`Discord webhook error HTTP ${res.statusCode}: ${responseBody}`));
                }
                resolve(responseBody);
            });
        });

        req.on('error', reject);
        req.write(data);
        req.end();
    });
}

function getWibParts(date = new Date()) {
    const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Jakarta',
        weekday: 'short',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
    }).formatToParts(date);

    const map = Object.fromEntries(parts.map(p => [p.type, p.value]));
    return {
        weekday: map.weekday,
        dateStr: `${map.year}-${map.month}-${map.day}`,
        hour: parseInt(map.hour, 10),
        minute: parseInt(map.minute, 10),
        timeStr: `${map.hour}:${map.minute}`
    };
}

function matchScheduleWindow(hour, minute) {
    const currentTotal = hour * 60 + minute;
    // Rentang toleransi 5 menit setelah jam target (misal 19:30 - 19:34)
    const schedules = [
        { code: '1930', target: 19 * 60 + 30, window: 5 },
        { code: '1950', target: 19 * 60 + 50, window: 5 },
        { code: '2010', target: 20 * 60 + 10, window: 5 },
        { code: '1050', target: 10 * 60 + 50, window: 5 },
        { code: '1100', target: 11 * 60 + 0,  window: 5 }
    ];

    return schedules.find(s => currentTotal >= s.target && currentTotal < s.target + s.window) || null;
}

async function runAlert() {
    const { weekday, dateStr, hour, minute, timeStr } = getWibParts(new Date());
    console.log(`Waktu server GitHub (WIB): ${weekday}, ${dateStr} ${timeStr}`);

    if (weekday === 'Sat') {
        console.log("Hari Sabtu — tidak ada pengiriman alert.");
        return;
    }

    const matched = matchScheduleWindow(hour, minute);
    if (!matched) {
        console.log(`Tidak ada jadwal alert aktif pada pukul ${timeStr}.`);
        return;
    }

    const lockKey = `${dateStr}_${matched.code}`;
    const canSend = await acquireLock(lockKey);
    if (!canSend) {
        console.log(`Alert ${matched.code} untuk tanggal ${dateStr} sudah dikirim sebelumnya (lock aktif).`);
        return;
    }

    const webhookUrl = await getWebhookFromSupabase('alert');

    if (matched.code === '1930') {
        await kirimDiscord(webhookUrl, {
            username: "Bapak Pemarah",
            content: `# Woi bro-bro sekalian! 📢 @everyone\n30 menit lagi aktivitas kota kita mulai (Pukul 20.00). Yang belum siap-siap, yuk bersiap merapat ya! 🔥`
        });
        console.log("Alert 19:30 berhasil dikirim.");
    } else if (matched.code === '1950') {
        await kirimDiscord(webhookUrl, {
            username: "Bapak Tukang Data",
            embeds: [{
                title: "⚠️ 10 MENIT LAGI KITA MASUK KOTA (19:50)",
                description: `Yuk persiapkan diri kalian, sebentar lagi jam 20.00 WIB kita mulai berRP.`,
                color: 16776960
            }]
        });
        console.log("Alert 19:50 berhasil dikirim.");
    } else if (matched.code === '2010') {
        await kirimDiscord(webhookUrl, {
            username: "Triad Handler Bot",
            embeds: [{
                title: "📌 PENGINGATAN SHIFT AKTIF (20:10)",
                description: `Shift sudah berjalan 10 menit. Pastikan yang sudah masuk kota segera melakukan Clock-In.`,
                color: 3447003
            }]
        });
        console.log("Alert 20:10 berhasil dikirim.");
    } else if (matched.code === '1050') {
        await kirimDiscord(webhookUrl, {
            username: "Bapak Dante",
            content: `# ⏰ **10 MENIT LAGI MENUJU FREE TIME / ISTIRAHAT (10:50)** @everyone\nBersiap-siap sebentar lagi masuk jam Freetime ya kawan-kawan!`
        });
        console.log("Alert 10:50 berhasil dikirim.");
    } else if (matched.code === '1100') {
        await kirimDiscord(webhookUrl, {
            username: "Ibuk Comel",
            content: `# 🎉 **JADWAL RP KITA BERAKHIR (11:00)** @everyone\nTerima kasih banyak atas kerja keras dan dedikasinya!\n# Jangan lupa istirahat ya!`
        });
        console.log("Alert 11:00 berhasil dikirim.");
    }
}

runAlert().catch((err) => {
    console.error("Terjadi kesalahan saat menjalankan alert bot:", err);
    process.exitCode = 1;
});
