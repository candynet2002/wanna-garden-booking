// wannaApp/shared/line-notify.js
// ตัวกลางส่งข้อความแจ้งเตือนเข้า LINE Bot ผ่าน Google Apps Script

const WG_LINE = {
    sendMessage: async function(messageText) {
        if (!messageText) return;
        const settings = WG_CONFIG.getSettings();
        
        // ถ้าแอดมินยังไม่ได้ใส่ LINE Token ให้ข้ามไปเงียบๆ ไม่ให้ระบบสะดุด
        if (!settings.line_channel_token || !settings.line_target_id) return;

        try {
            await fetch(WG_CONFIG.GOOGLE_SCRIPT_URL, {
                method: 'POST',
                headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                body: JSON.stringify({
                    action: 'SEND_LINE_BOT',
                    payload: { message: messageText }
                })
            });
        } catch (err) {
            console.log('LINE Notify queued/offline:', err);
        }
    }
};
