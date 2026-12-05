# Dynamic App Manifests (`apps.d/`)

วางไฟล์ `.json` ในโฟลเดอร์นี้เพื่อให้ `/applications` และ `Launcher Bar` ตรวจพบและแสดงแอปโดยอัตโนมัติ หรือยิง `POST /api/apps/register`

## ตัวอย่างไฟล์ `<app-id>.json`

```json
{
  "id": "my-service",
  "label": "My Service",
  "emoji": "🚀",
  "group": "Homelab",
  "url": "/my-service",
  "description": "คำอธิบายความสามารถของแอป",
  "version": "1.0.0",
  "embed": true,
  "family": false,
  "entryPoints": [
    { "label": "Web UI", "url": "/my-service", "type": "ui" },
    { "label": "Health API", "url": "/api/my-service/health", "type": "api" }
  ],
  "functions": [
    { "name": "Run Task", "description": "สั่งทำงานหลัก", "endpoint": "/api/my-service/run", "method": "POST" }
  ]
}
```
