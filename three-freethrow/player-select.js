// ----------------------------------------------------
// UNIFIED PLAYER SELECT MODULE (player-select.js)
// ----------------------------------------------------
import { Players } from './players.js';

let currentOnSelectCallback = null;
let currentOnCancelCallback = null;
let currentFilterPos = 'ALL';

function formatHexColor(num) {
  if (typeof num === 'number') {
    return '#' + num.toString(16).padStart(6, '0');
  }
  return num || '#3b82f6';
}

// 动态渲染选人 Modal 蒙层卡片列表（支持 Filter 位置筛选）
export function renderPlayerCardsGrid(playersData = Players) {
  const container = document.querySelector('.player-cards-grid');
  if (!container || !playersData) return;

  container.innerHTML = '';

  for (const key in playersData) {
    if (key === 'default') continue;
    const p = playersData[key];
    const info = p.info || {};
    const pos = (info.position || '').toUpperCase();

    // 位置 Filter 筛选逻辑 (支持精确匹配或包含匹配)
    if (currentFilterPos !== 'ALL') {
      if (!pos.includes(currentFilterPos)) {
        continue;
      }
    }

    const hexColor = formatHexColor(info.jerseyColor);

    const card = document.createElement('div');
    card.className = 'player-card';
    card.setAttribute('data-player', key);
    card.style.setProperty('--card-accent', hexColor);
    card.style.setProperty('--card-glow', hexColor + '66');

    card.innerHTML = `
      <div class="card-badge">${info.team || ''} #${info.number || 0} · ${info.position || 'G'}</div>
      <div class="card-jersey-preview">${info.number || 0}</div>
      <div class="player-name">${info.name || key}</div>
      <div class="player-desc">${info.desc || ''}</div>
      <button class="btn-select-player">選択する</button>
    `;

    card.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      handlePlayerChosen(key);
    });

    container.appendChild(card);
  }
}

function handlePlayerChosen(playerKey) {
  const cb = currentOnSelectCallback;
  currentOnSelectCallback = null;
  currentOnCancelCallback = null;
  closePlayerSelect();
  if (typeof cb === 'function') {
    cb(playerKey);
  }
}

export function openPlayerSelect(onSelectCallback, onCancelCallback = null) {
  currentOnSelectCallback = onSelectCallback;
  currentOnCancelCallback = onCancelCallback;
  renderPlayerCardsGrid(Players);
  bindFilterTabDirectEvents();

  const overlay = document.getElementById('player-select-overlay');
  if (overlay) {
    overlay.classList.remove('hidden');
  }
}

export function closePlayerSelect() {
  const overlay = document.getElementById('player-select-overlay');
  if (overlay) {
    overlay.classList.add('hidden');
  }
  if (typeof currentOnCancelCallback === 'function') {
    const cancelCb = currentOnCancelCallback;
    currentOnCancelCallback = null;
    currentOnSelectCallback = null;
    cancelCb();
  }
}

// 挂载 Tab 按钮的原生直接点击事件
function bindFilterTabDirectEvents() {
  const tabs = document.querySelectorAll('.filter-tab');
  tabs.forEach(tab => {
    // 避免重复挂载
    tab.replaceWith(tab.cloneNode(true));
  });

  const refreshedTabs = document.querySelectorAll('.filter-tab');
  refreshedTabs.forEach(tab => {
    tab.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();

      const targetPos = tab.getAttribute('data-pos') || 'ALL';
      currentFilterPos = targetPos;

      refreshedTabs.forEach(t => t.classList.remove('active'));
      tab.classList.add('active');

      renderPlayerCardsGrid(Players);
    });
  });
}

// 绑定全局事件监听
export function setupPlayerSelectEvents() {
  const overlay = document.getElementById('player-select-overlay');
  if (overlay) {
    overlay.addEventListener('click', (e) => {
      // 点击背景关闭
      if (e.target === overlay) {
        closePlayerSelect();
      }
    });
  }

  const closeBtn = document.getElementById('btn-close-player-select');
  if (closeBtn) {
    closeBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      closePlayerSelect();
    });
  }

  window.addEventListener('keydown', (e) => {
    if (e.code === 'Escape') {
      closePlayerSelect();
    }
  });

  bindFilterTabDirectEvents();
}
