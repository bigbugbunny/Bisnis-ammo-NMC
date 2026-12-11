const https = require('https');

// Konfigurasi Supabase (ambil dari GitHub Actions Secrets / Environment)
const SUPABASE_URL = process.env.SUPABASE_URL || "https://atibhgbpdxvjngqdiklg.supabase.co";
const SUPABASE_KEY = process.env.SUPABASE_KEY || "";

function fetchJson(url, headers = {}) {
    return new Promise((resolve, reject) => {
        const urlObj = new URL(url);
        const options = {
            hostname: urlObj.hostname,
            path: urlObj.pathname + urlObj.search,
            method: 'GET',
            headers: headers
        };

        https.get(options, (res) => {
            let data = '';
            res.on('data', (chunk) => { data += chunk; });
            res.on('end', () => {
                if (res.statusCode && (res.statusCode < 200 || res.statusCode >= 300)) {
                    return reject(new Error(`HTTP ${res.statusCode}: ${data}`));
                }
                try {
                    resolve(JSON.parse(data));
                } catch (err) {
                    reject(err);
                }
            });
        }).on('error', (err) => {
            reject(err);
        });
    });
}

// Mengambil URL webhook dari tabel app_webhooks di Supabase
async function getWebhookFromSupabase(keyName) {
    if (!SUPABASE_KEY) {
        throw new Error("SUPABASE_KEY belum diatur di environment/secrets.");
    }

    const endpoint = `${SUPABASE_URL}/rest/v1/app_webhooks?key_name=eq.${encodeURIComponent(keyName)}&select=url&limit=1`;
    const rows = await fetchJson(endpoint, {
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${SUPABASE_KEY}`,
        'Content-Type': 'application/json'
    });

    return Array.isArray(rows) && rows.length > 0 ? rows[0].url : null;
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

        req.on('error', (err) => { reject(err); });
        req.write(data);
        req.end();
    });
}

async function runAlert() {
    const now = new Date();
    const optionsTime = { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', hour12: false };
    const timeString = new Intl.DateTimeFormat('en-GB', optionsTime).format(now);

    console.log(`Waktu server GitHub (WIB): ${timeString}`);

    try {
        if (timeString === "20:30") {
            const webhookUrl = await getWebhookFromSupabase('alert');
            await kirimDiscord(webhookUrl, {
                username: "Bapak Pemarah",
                content: `# Woi bro-bro sekalian! 📢 @everyone\n30 menit lagi aktivitas kota malam ini kita mulai (Pukul 21.00). Yang belum siap-siap, yuk bersiap merapat ya! 🔥`
            });
            console.log("Alert 20:30 berhasil dikirim.");
        }
        else if (timeString === "20:50") {
            const webhookUrl = await getWebhookFromSupabase('alert');
            await kirimDiscord(webhookUrl, {
                username: "Bapak Tukang Data",
                embeds: [{
                    title: "⚠️ 10 MENIT LAGI KITA MASUK KOTA (20:50)",
                    description: `Yuk persiapkan diri kalian, sebentar lagi jam 21.00 WIB kita mulai berRP malam ini.`,
                    color: 16776960
                }]
            });
            console.log("Alert 20:50 berhasil dikirim.");
        }
        else if (timeString === "00:25") {
            const webhookUrl = await getWebhookFromSupabase('alert');
            await kirimDiscord(webhookUrl, {
                username: "Bapak Dante",
                content: `# ⏰ **10 MENIT LAGI MENUJU FREE TIME / ISTIRAHAT** @everyone\nBersiap-siap sebentar lagi masuk jam Freetime ya kawan-kawan!`
            });
            console.log("Alert 00:25 berhasil dikirim.");
        }
        else if (timeString === "01:00") {
            const webhookUrl = await getWebhookFromSupabase('alert');
            await kirimDiscord(webhookUrl, {
                username: "Ibuk Comel",
                content: `# 🎉 **JADWAL RP KITA BERAKHIR** @everyone\nTerima kasih banyak atas kerja keras dan dedikasinya malam ini!\n# Jangan lupa istirahat ya!`
            });
            console.log("Alert 01:00 berhasil dikirim.");
        }
        else {
            console.log(`Tidak ada jadwal alert pada pukul ${timeString}.`);
        }
    } catch (err) {
        console.error("Terjadi kesalahan saat menjalankan alert bot:", err);
        process.exitCode = 1;
    }
}

runAlert();
