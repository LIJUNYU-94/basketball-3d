# 🏀 Shopify Free Throw Game Section (`ft-game`)

这是一个专为 Shopify 设计的 3D 篮球罚球挑战赛 Liquid Section 组件。
基于 Three.js 和 GLTF 3D 模型构建，完美适配 Shopify 主题架构，零冲突、即插即用。

---

## 📁 目录结构

```text
ft-game/
├── sections/
│   └── freethrow-game.liquid   # Shopify 主题 Section 核心模板
├── assets/
│   └── shooting_goal.glb       # 3D 篮架模型文件
├── index.html                  # 本地测试与预览文件 (模拟 Shopify Liquid 渲染)
└── README.md                   # 说明文档与 API 接入指南
```

---

## 🚀 如何安装到 Shopify 主题

### 步骤 1：上传 3D 模型文件
1. 登录 Shopify 后台，点击 **Online Store (在线商店) -> Themes (模版)**。
2. 在当前活跃主题点击 **Actions (...) -> Edit code (编辑代码)**。
3. 在左侧目录树找到 **Assets (资源)** 文件夹，点击 **Add a new asset (添加新资源)**。
4. 上传 `ft-game/assets/shooting_goal.glb`。

> 💡 *你也可以直接上传到 Shopify 后台的 **Content -> Files** 中，若上传到 Files，请复制 CDN 链接。*

### 步骤 2：创建 Liquid Section
1. 在主题代码编辑界面左侧，找到 **Sections (分区)** 文件夹。
2. 点击 **Add a new section (添加新分区)**。
3. 文件名输入：`freethrow-game`（Shopify 会自动加上 `.liquid`）。
4. 将 `ft-game/sections/freethrow-game.liquid` 中的全部代码复制并粘贴进去，点击 **Save (保存)**。

### 步骤 3：在主题编辑器中添加该 Section
1. 回到 Shopify 后台，点击 **Customize (自定义主题)**。
2. 在任意页面（如首页、活动落地页）点击 **Add section (添加分区)**。
3. 搜索并选择 **Free Throw Game**。
4. 在右侧面板中，仅提供你所要求的边距设置项：
   - **Top Padding (上内边距)** (0 ~ 120px)
   - **Bottom Padding (下内边距)** (0 ~ 120px)
   - **Top Margin (上外边距)** (0 ~ 120px)
   - **Bottom Margin (下外边距)** (0 ~ 120px)
5. 点击 **Save** 发布即可！

---

## 🔌 游戏分数 API 接口接入说明

在 `freethrow-game.liquid` 中已经预留了标准的分数接收接口。每当用户投完 5 球结算时，系统会自动触发以下两种调用方式：

### 方式 1：监听 DOM 自定义事件（推荐）
在你的主题全局 JS（如 `theme.js` / `global.js`）或任意页面 `<script>` 中添加：

```javascript
document.addEventListener('shopify:freethrow:completed', function(event) {
  const data = event.detail;
  console.log('收到罚球结算数据:', data);
  
  // data 包含以下字段：
  // data.madeShots  -> 命中数 (例如: 5)
  // data.totalShots -> 总次数 (5)
  // data.scoreRatio -> 分数字符串 ("5 / 5")
  // data.accuracy   -> 命中百分比 (100)
  // data.rankTitle  -> 评级 ("EXCELLENT" | "GREAT" | "NICE" | "GOOD TRY")
  // data.playerKey  -> 选择的球员ID ("curry")
  // data.playerName -> 选择的球员姓名 ("Stephen Curry")
  // data.timestamp  -> 结算时间戳

  // 示例：发送到你的后端 / Shopify App Proxy / Klaviyo
  fetch('/apps/freethrow-game/api/submit-score', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  })
  .then(res => res.json())
  .then(resData => {
    console.log('分数已成功同步至后端:', resData);
  });
});
```

### 方式 2：全局 Window 回调函数
在页面中定义全局函数：

```javascript
window.onFreeThrowScoreSubmit = function(scoreData) {
  console.log('全局函数接收到分数:', scoreData);
  if (scoreData.madeShots >= 4) {
    alert('恭喜获得 9 折优惠券代码：BASKETBALLWINNER');
  }
};
```

---

## 🎮 游戏操作指南
- **电脑端**：按住键盘 <kbd>D</kbd> 键蓄力，当指针到达 45° 完美绿色区间时松开 <kbd>D</kbd> 投篮。
- **手机/平板端**：按住屏幕底部的 **🏀 シュート (長押し)** 按钮蓄力，在 45° 区间松手即可出手投篮。
