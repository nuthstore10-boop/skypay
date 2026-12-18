SKYPAYKH WEBSITE
================

របៀប Deploy
- Render Start Command: npm start
- Main page: index.html
- Roblox page: roblox.html

Cloudflare Worker ថ្មី
- Worker URL: https://skypaykh.nuthstore10.workers.dev
- Roblox lookup endpoint: POST https://skypaykh.nuthstore10.workers.dev/lookup
- Request JSON: {"username":"RobloxUsername"}
- Worker ត្រឡប់ user.id, user.username, user.displayName និង user.avatarUrl។

ចំណុចដែលបានកែ
- Roblox Lookup ប្ដូរទៅ Worker SKYPAYKH ថ្មី។
- ដកការហៅទៅ Worker jn-roblox-lookup ចាស់។
- ដកការហៅ Telegram Worker ចាស់ /order-3 និង /status ចេញពី frontend។
- ការចុចបន្តបង់ប្រាក់ឥឡូវបង្ហាញ QR និង countdown ប៉ុណ្ណោះ។
- មិនបញ្ជូន order ទៅ supplier ដោយស្វ័យប្រវត្តិទេ ព្រោះមិនទាន់មានប្រព័ន្ធផ្ទៀងផ្ទាត់ការទូទាត់។

សំខាន់អំពីការបញ្ជាទិញ
- Worker មាន POST /order ដែលអាចបង្កើតការបញ្ជាទិញពិត និងប្រើ supplier balance។
- កុំហៅ /order ពី browser frontend និងកុំដាក់ STORE_SECRET នៅក្នុង script.js។
- ត្រូវភ្ជាប់ពី backend/server ដែលរក្សា STORE_SECRET ជា secret និងត្រូវផ្ទៀងផ្ទាត់ការទូទាត់មុន។
- QR ក្នុង Website គឺរូបដែលអ្នកកំណត់ក្នុង https://res.cloudinary.com/fdvap2mv/image/upload/f_auto,q_auto/3183 ឬកែ URL ក្នុង roblox.html។
- Telegram support link ក្នុង HTML នៅតែជាតំណចាស់រហូតដល់អ្នកផ្ដល់ Username/Link Telegram ថ្មី។

ការកំណត់ Worker Secrets
BOT_TOKEN              Secret
ADMIN_ID               Variable ឬ Secret
BUYSELLROBUX_API_KEY   Secret
STORE_SECRET           Secret

រូបភាព
- អ្នកអាចប្ដូរ Logo, Banner, Roblox package images និង QR ដោយកែ URL/ឯកសាររូបភាពក្នុង HTML និង script.js។
