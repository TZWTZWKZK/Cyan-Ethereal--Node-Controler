# Cyan-Ethereal青玄 - Graph Link Demo

一个极简的“图谱”Web Demo，目标是实现：**节点单点后按住拖动即可产生关联的带箭头连线**，松开到另一个节点时创建关联。
![图片说明](/.data/node.png)
## 使用方式

- **方式 A（推荐，支持“数据库+跨端同步”）**：启动内置服务端（会把数据保存到 `.data/graph-db.json`，并用 WebSocket 同步到其他端）
  - 先确认已安装 Node.js（LTS 即可）
  - 在项目目录执行：

```bash
cd D:\0CODE\ObsidianPlus
npm install
npm run dev
```

- 然后浏览器打开：`http://localhost:5174`
- **方式 B（纯静态，不含跨端同步）**：

```bash
cd D:\0CODE\ObsidianPlus
npm run dev:static
```

## 交互

- **创建关联**：左键按住节点拖动，松开到另一个节点上创建一条带箭头的连线
- **移动节点**：按住 `Alt` 再左键拖动节点（线会跟随更新）
- **新增节点**：在空白处双击
- **导出数据**：点击“导出 JSON”（会尝试复制到剪贴板）

## 数据结构

```json
{
  "nodes": [{ "id": "...", "label": "...", "x": 100, "y": 200 }],
  "edges": [{ "id": "...", "from": "nodeId", "to": "nodeId" }]
}
```

