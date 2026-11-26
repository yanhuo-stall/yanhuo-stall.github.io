import { ICONS } from './icons.js';
import { sfx } from './audio.js';
import { DISHES, STAFF_LIST, SHOP_UPGRADES, NEIGHBORS } from './data.js';

// Deep clone mutable progression catalogs
const dishes = structuredClone(DISHES);
const staff = structuredClone(STAFF_LIST);
const shopUpgrades = structuredClone(SHOP_UPGRADES);
const neighbors = structuredClone(NEIGHBORS);

const CUSTOMER_TEMPLATES = [
  { name: '学妹小雨', sprite: 'assets/char-schoolgirl.png', neighborId: 'schoolgirl' },
  { name: '耳机少年阿哲', sprite: 'assets/char-headphones-boy.png', neighborId: 'headphones' },
  { name: '邻家王阿姨', sprite: 'assets/char-auntie.png', neighborId: 'auntie' },
  { name: '吉他青年阿风', sprite: 'assets/char-busker.png', neighborId: 'busker' },
];

const TABLE_SEATS = [
  { x: 14.5, y: 56.5 },
  { x: 87.5, y: 56.5 },
  { x: 14.5, y: 68.5 },
  { x: 87.5, y: 68.5 },
];

const state = {
  money: 948600,
  totalServed: 148,
  vipServed: 3,
  boostRemaining: 0, // seconds; 0 = ready to activate
  attractCooldown: 0, // seconds; 0 = ready
  seasoning: 'salty', // 'salty' | 'sweet'
  scallionPref: true, // true = 加葱, false = 免葱
  steamerStock: 1,
  steamerCooking: false,
  soymilkStock: 2,
  soymilkCooking: false,
  tofuReady: null, // null | 'salty' | 'sweet'
  griddleCooking: false,
  griddleProgress: 0,
  jianbingReady: null, // null | { scallion: boolean }
  vipAvailable: true,
  vipActiveOrder: false,
  catAwakeUntil: 0,
  redDots: { dishes: true, staff: true, shop: true, neighbors: true },
  slots: [null, null, null],
  diners: [],
  walkers: [],
};

// Seed initial 3 customers matching the reference screenshot
function seedInitialCustomers() {
  state.slots[0] = {
    id: 1,
    name: '学妹小雨',
    sprite: 'assets/char-schoolgirl.png',
    neighborId: 'schoolgirl',
    patience: 26,
    maxPatience: 100,
    drainRate: 0.55,
    items: [
      { type: 'jianbing', scallion: true, done: false },
      { type: 'soymilk', done: false },
    ],
  };

  state.slots[1] = {
    id: 2,
    name: '邻家王阿姨',
    sprite: 'assets/char-auntie.png',
    neighborId: 'auntie',
    patience: 60,
    maxPatience: 100,
    drainRate: 0.45,
    items: [
      { type: 'jianbing', scallion: true, done: false },
      { type: 'tofu', flavor: 'salty', done: false },
    ],
  };

  state.slots[2] = {
    id: 3,
    name: '耳机少年阿哲',
    sprite: 'assets/char-headphones-boy.png',
    neighborId: 'headphones',
    patience: 28,
    maxPatience: 100,
    drainRate: 0.52,
    items: [
      { type: 'jianbing', scallion: false, done: false },
    ],
  };
}

let nextCustomerId = 10;

function createRandomOrder(isVip = false) {
  if (isVip) {
    return {
      id: ++nextCustomerId,
      name: '必吃榜林评委',
      sprite: 'assets/char-vip-critic.png',
      neighborId: 'vip_critic',
      isVip: true,
      patience: 100,
      maxPatience: 100,
      drainRate: 0.65,
      items: [
        { type: 'jianbing', scallion: true, done: false },
        { type: 'tofu', flavor: 'salty', done: false },
        { type: 'soymilk', done: false },
      ],
    };
  }

  const tpl = CUSTOMER_TEMPLATES[Math.floor(Math.random() * CUSTOMER_TEMPLATES.length)];
  const pool = [
    { type: 'jianbing', scallion: Math.random() > 0.35, done: false },
    { type: 'soymilk', done: false },
    { type: 'tofu', flavor: Math.random() > 0.4 ? 'salty' : 'sweet', done: false },
    { type: 'baozi', done: false },
  ];

  // Headphones boy prefers no scallion
  if (tpl.neighborId === 'headphones') {
    pool[0].scallion = false;
  }

  const count = Math.random() > 0.35 ? 2 : 1;
  const picked = [];
  const usedTypes = new Set();
  while (picked.length < count) {
    const candidate = pool[Math.floor(Math.random() * pool.length)];
    if (!usedTypes.has(candidate.type)) {
      usedTypes.add(candidate.type);
      picked.push({ ...candidate });
    }
  }

  const awningBonus = 1 - (shopUpgrades[0].level - 1) * 0.08;
  return {
    id: ++nextCustomerId,
    name: tpl.name,
    sprite: tpl.sprite,
    neighborId: tpl.neighborId,
    patience: 96,
    maxPatience: 100,
    drainRate: 0.72 * awningBonus,
    items: picked,
  };
}

// Compute passive income per second (starts at exactly 330.0 元/秒)
function getPassivePerSec() {
  const staffSum = staff.reduce((acc, s) => acc + (s.level > 0 ? s.passivePerSec + (s.level - (s.id === 'grandpa' ? 6 : 5)) * 28 : 0), 0);
  // Base 330.0 from grandpa (180) + ajie (150) plus upgrades
  const dishExtra = dishes.reduce((acc, d) => {
    const initialLevel = d.id === 'jianbing' ? 5 : d.id === 'baozi' ? 3 : 4;
    return acc + Math.max(0, d.level - initialLevel) * 18;
  }, 0);
  const courtyardLevel = shopUpgrades[3].level;
  const mult = 1 + (courtyardLevel - 2) * 0.15;
  const boost = state.boostRemaining > 0 ? 2 : 1;
  return (staffSum + dishExtra) * mult * boost;
}

function getDishPrice(type, isVip = false) {
  const dish = dishes.find((d) => d.id === type);
  const tableTip = (shopUpgrades[2].level - 3) * 8;
  const base = dish ? dish.basePrice + (dish.level - 3) * 4 + tableTip : 15;
  const boost = state.boostRemaining > 0 ? 2 : 1;
  return Math.round(base * (isVip ? 4 : 1) * boost);
}

function formatMoney(amount) {
  if (amount >= 10000) {
    return `${(amount / 10000).toFixed(2)}万`;
  }
  return `${Math.floor(amount)}元`;
}

// DOM Refs
const el = {
  moneyDisplay: document.getElementById('money-display'),
  incomeDisplay: document.getElementById('income-display'),
  attractBtn: document.getElementById('attract-btn'),
  attractBar: document.getElementById('attract-cooldown-bar'),
  boostBtn: document.getElementById('boost-btn'),
  boostLabel: document.getElementById('boost-label'),
  boostBar: document.getElementById('boost-timer-bar'),
  soundBtn: document.getElementById('sound-btn'),
  iconSound: document.getElementById('icon-sound'),
  vipBanner: document.getElementById('vip-banner'),
  vipBannerText: document.getElementById('vip-banner-text'),
  customersLayer: document.getElementById('customers-layer'),
  dinersLayer: document.getElementById('diners-layer'),
  streetWalkersLayer: document.getElementById('street-walkers-layer'),
  fxLayer: document.getElementById('fx-layer'),
  staffGrandpa: document.getElementById('staff-grandpa'),
  staffYoungChef: document.getElementById('staff-young-chef'),
  griddleSizzle: document.getElementById('griddle-sizzle-fx'),
  counterSteamerBadge: document.getElementById('counter-steamer-badge'),
  counterSteamerCount: document.getElementById('counter-steamer-count'),
  counterSoymilkBadge: document.getElementById('counter-soymilk-badge'),
  counterSoymilkCount: document.getElementById('counter-soymilk-count'),
  catActor: document.getElementById('cat-actor'),
  pillSalty: document.getElementById('pill-salty'),
  pillSweet: document.getElementById('pill-sweet'),
  pillScallion: document.getElementById('pill-scallion'),
  scallionToggleLabel: document.getElementById('scallion-toggle-label'),
  iconScallionToggle: document.getElementById('icon-scallion-toggle'),
  cardSteamer: document.getElementById('card-steamer'),
  badgeSteamer: document.getElementById('badge-steamer'),
  subSteamer: document.getElementById('sub-steamer'),
  cardTofu: document.getElementById('card-tofu'),
  subTofu: document.getElementById('sub-tofu'),
  cardGriddle: document.getElementById('card-griddle'),
  subGriddle: document.getElementById('sub-griddle'),
  progressGriddle: document.getElementById('progress-griddle'),
  cardJianbing: document.getElementById('card-jianbing'),
  badgeJianbing: document.getElementById('badge-jianbing'),
  subJianbing: document.getElementById('sub-jianbing'),
  cardSoymilk: document.getElementById('card-soymilk'),
  badgeSoymilk: document.getElementById('badge-soymilk'),
  subSoymilk: document.getElementById('sub-soymilk'),
  cardTrash: document.getElementById('card-trash'),
  toastStack: document.getElementById('toast-stack'),
  modalBackdrop: document.getElementById('modal-backdrop'),
  modalTitle: document.getElementById('modal-title'),
  modalTitleIcon: document.getElementById('modal-title-icon'),
  modalBody: document.getElementById('modal-body'),
  modalCloseBtn: document.getElementById('modal-close-btn'),
};

function injectStaticIcons() {
  document.getElementById('hud-coin-icon').innerHTML = ICONS.coinBag;
  document.getElementById('icon-flame').innerHTML = ICONS.flame;
  document.getElementById('icon-bolt').innerHTML = ICONS.bolt;
  el.iconSound.innerHTML = ICONS.soundOn;

  document.getElementById('icon-dishes').innerHTML = ICONS.dishes;
  document.getElementById('icon-staff').innerHTML = ICONS.staff;
  document.getElementById('icon-shop').innerHTML = ICONS.shop;
  document.getElementById('icon-neighbors').innerHTML = ICONS.neighbors;

  document.getElementById('counter-steamer-icon').innerHTML = ICONS.baoziDouble;
  document.getElementById('counter-soymilk-icon').innerHTML = ICONS.soymilkOrder;

  document.getElementById('icon-salty').innerHTML = ICONS.salty;
  document.getElementById('icon-sweet').innerHTML = ICONS.sweet;
  el.iconScallionToggle.innerHTML = ICONS.scallion;

  document.getElementById('icon-station-steamer').innerHTML = ICONS.baozi;
  document.getElementById('icon-station-tofu').innerHTML = ICONS.tofu;
  document.getElementById('icon-station-griddle').innerHTML = ICONS.griddle;
  document.getElementById('icon-station-jianbing').innerHTML = ICONS.jianbing;
  document.getElementById('icon-station-soymilk').innerHTML = ICONS.soymilk;
  document.getElementById('icon-station-trash').innerHTML = ICONS.trash;
}

function showToast(msg) {
  const node = document.createElement('div');
  node.className = 'toast-msg';
  node.textContent = msg;
  el.toastStack.appendChild(node);
  setTimeout(() => node.remove(), 2200);
}

function spawnFloatFx(xPct, yPct, text) {
  const node = document.createElement('div');
  node.className = 'float-fx';
  node.style.left = `${xPct}%`;
  node.style.top = `${yPct}%`;
  node.textContent = text;
  el.fxLayer.appendChild(node);
  setTimeout(() => node.remove(), 1150);
}

function renderOrderItemHtml(item) {
  let iconSvg = ICONS.jianbing;
  let tagHtml = '';

  if (item.type === 'jianbing') {
    iconSvg = ICONS.jianbing;
    tagHtml = item.scallion
      ? `<span class="order-item-tag tag-scallion">${ICONS.scallion}葱</span>`
      : `<span class="order-item-tag tag-no-scallion">${ICONS.noScallion}葱</span>`;
  } else if (item.type === 'soymilk') {
    iconSvg = ICONS.soymilkOrder;
    tagHtml = `<span class="order-item-tag">热豆浆</span>`;
  } else if (item.type === 'tofu') {
    iconSvg = ICONS.tofuBowl;
    tagHtml = item.flavor === 'salty'
      ? `<span class="order-item-tag tag-salty">${ICONS.salty}咸</span>`
      : `<span class="order-item-tag tag-sweet">${ICONS.sweet}甜</span>`;
  } else if (item.type === 'baozi') {
    iconSvg = ICONS.baoziDouble;
    tagHtml = `<span class="order-item-tag">鲜肉包</span>`;
  }

  return `
    <div class="order-item ${item.done ? 'is-done' : ''}">
      <div class="order-item-icon">${iconSvg}</div>
      ${tagHtml}
    </div>
  `;
}

function renderCustomers() {
  let html = '';

  state.slots.forEach((cust, idx) => {
    if (!cust) return;
    const ratio = Math.max(0, Math.min(100, (cust.patience / cust.maxPatience) * 100));
    const urgent = ratio <= 34;
    const barColor = ratio > 55 ? 'var(--green-bar)' : ratio > 32 ? 'var(--orange-bar)' : 'var(--red-bar)';

    html += `
      <div class="customer-slot slot-${idx}" data-slot="${idx}">
        <div class="order-bubble ${urgent ? 'is-urgent' : ''}" data-slot="${idx}">
          ${cust.items.map(renderOrderItemHtml).join('')}
          <div class="patience-track">
            <div class="patience-fill" style="width:${ratio}%;background:${barColor}"></div>
          </div>
        </div>
        <div class="customer-sprite-wrap" data-slot="${idx}" title="${cust.name}">
          <img src="${cust.sprite}" alt="${cust.name}" />
        </div>
      </div>
    `;
  });

  // Render VIP Critic standing foreground when available
  html += `
    <div class="vip-critic-actor ${state.vipAvailable ? '' : 'hidden'}" id="vip-critic-actor" title="点击接待必吃榜评委">
      <div class="vip-alert-badge">!</div>
      <img class="vip-critic-img" src="assets/char-vip-critic.png" alt="必吃榜评委" />
      <div class="vip-ground-ring"></div>
    </div>
  `;

  el.customersLayer.innerHTML = html;

  // Bind click on customer slots & VIP actor
  el.customersLayer.querySelectorAll('.customer-slot').forEach((node) => {
    node.addEventListener('click', () => {
      const slotIdx = Number(node.dataset.slot);
      tryServeSpecificCustomer(slotIdx);
    });
  });

  const vipActor = document.getElementById('vip-critic-actor');
  if (vipActor) {
    vipActor.addEventListener('click', openVipModal);
  }
}

function renderDiners() {
  el.dinersLayer.innerHTML = state.diners
    .map(
      (d) => `
      <div class="diner-actor" style="left:${d.x}%;top:${d.y}%">
        <span class="diner-heart">${d.isVip ? '⭐' : '💛'}</span>
        <img src="${d.sprite}" alt="${d.name}" />
      </div>
    `
    )
    .join('');
}

function renderHudAndStations() {
  el.moneyDisplay.textContent = formatMoney(state.money);
  el.incomeDisplay.textContent = `+${getPassivePerSec().toFixed(1)} 元/秒`;

  // Attract cooldown bar
  if (state.attractCooldown > 0) {
    el.attractBar.style.transform = `scaleX(${state.attractCooldown / 10})`;
  } else {
    el.attractBar.style.transform = 'scaleX(1)';
  }

  // Boost button
  if (state.boostRemaining > 0) {
    el.boostBtn.classList.add('is-active');
    el.boostLabel.textContent = `×2 ${Math.ceil(state.boostRemaining)}s`;
    el.boostBar.style.transform = `scaleX(${state.boostRemaining / 20})`;
  } else {
    el.boostBtn.classList.remove('is-active');
    el.boostLabel.textContent = '×2';
    el.boostBar.style.transform = 'scaleX(0)';
  }

  // VIP Banner
  if (state.vipAvailable) {
    el.vipBanner.classList.remove('hidden');
    el.vipBannerText.textContent = '微服私访的必吃榜评委来啦 · 点击接待';
  } else if (state.vipActiveOrder) {
    el.vipBanner.classList.remove('hidden');
    el.vipBannerText.textContent = '必吃榜评委品鉴中 · 完成订单享4倍赏金！';
  } else {
    el.vipBanner.classList.add('hidden');
  }

  // Countertop badges
  el.counterSteamerCount.textContent = `×${state.steamerStock}`;
  el.counterSteamerBadge.classList.toggle('is-empty', state.steamerStock === 0);
  el.counterSoymilkCount.textContent = `×${state.soymilkStock}`;
  el.counterSoymilkBadge.classList.toggle('is-empty', state.soymilkStock === 0);

  // Seasoning pills
  el.pillSalty.classList.toggle('active', state.seasoning === 'salty');
  el.pillSweet.classList.toggle('active', state.seasoning === 'sweet');

  const showScallionToggle = state.griddleCooking || state.jianbingReady !== null;
  el.pillScallion.classList.toggle('hidden-until-active', !showScallionToggle);
  el.pillScallion.classList.toggle('no-scallion', !state.scallionPref);
  if (el.pillScallion.dataset.lastState !== String(state.scallionPref)) {
    el.pillScallion.dataset.lastState = String(state.scallionPref);
    el.iconScallionToggle.innerHTML = state.scallionPref ? ICONS.scallion : ICONS.noScallion;
    el.scallionToggleLabel.textContent = state.scallionPref ? '加葱' : '免葱';
  }

  // Station 1: Steamer
  el.cardSteamer.classList.toggle('is-ready', state.steamerStock > 0);
  el.cardSteamer.classList.toggle('is-cooking', state.steamerCooking);
  el.badgeSteamer.classList.toggle('hidden', state.steamerStock === 0);
  el.badgeSteamer.textContent = `×${state.steamerStock}`;
  el.subSteamer.textContent = state.steamerCooking ? '蒸制中...' : state.steamerStock > 0 ? `备好×${state.steamerStock}` : '点我蒸';
  el.staffGrandpa.classList.toggle('is-cooking', state.steamerCooking);

  // Station 2: Tofu Pudding
  el.cardTofu.classList.toggle('is-ready', state.tofuReady !== null);
  el.subTofu.textContent = state.tofuReady ? (state.tofuReady === 'salty' ? '备好·咸' : '备好·甜') : '点我舀';

  // Station 3: Griddle
  el.cardGriddle.classList.toggle('is-cooking', state.griddleCooking);
  el.subGriddle.textContent = state.griddleCooking ? '摊饼中...' : '点我摊';
  el.progressGriddle.style.width = `${state.griddleProgress}%`;
  el.griddleSizzle.classList.toggle('active', state.griddleCooking);
  el.staffYoungChef.classList.toggle('is-cooking', state.griddleCooking);

  // Station 4: Jianbing Plate
  el.cardJianbing.classList.toggle('is-ready', state.jianbingReady !== null);
  if (state.jianbingReady) {
    el.badgeJianbing.classList.remove('hidden');
    el.badgeJianbing.textContent = state.jianbingReady.scallion ? '葱' : '免葱';
    el.subJianbing.textContent = '点我上餐!';
  } else {
    el.badgeJianbing.classList.add('hidden');
    el.subJianbing.textContent = '空盘';
  }

  // Station 5: Hot Soy Milk
  el.cardSoymilk.classList.toggle('is-ready', state.soymilkStock > 0);
  el.cardSoymilk.classList.toggle('is-cooking', state.soymilkCooking);
  el.badgeSoymilk.classList.toggle('hidden', state.soymilkStock === 0);
  el.badgeSoymilk.textContent = `×${state.soymilkStock}`;
  const someoneWantsSoymilk = state.slots.some((c) => c && c.items.some((it) => !it.done && it.type === 'soymilk'));
  el.subSoymilk.textContent = state.soymilkCooking
    ? '现磨中...'
    : state.soymilkStock > 0
      ? (someoneWantsSoymilk ? '点我上餐!' : `备好×${state.soymilkStock}`)
      : '点我煮';
}

function fulfillCustomerItem(slotIdx, itemIdx) {
  const cust = state.slots[slotIdx];
  if (!cust) return;
  const item = cust.items[itemIdx];
  item.done = true;

  const earn = getDishPrice(item.type, cust.isVip);
  state.money += earn;
  cust.patience = Math.min(100, cust.patience + 18);

  const slotX = slotIdx === 0 ? 30 : slotIdx === 1 ? 50 : 70;
  sfx.playServe();
  spawnFloatFx(slotX, 34, `+${earn}元`);

  // Check if entire order is complete
  if (cust.items.every((i) => i.done)) {
    const bonus = Math.round(earn * 0.4);
    state.money += bonus;
    state.totalServed += 1;
    if (cust.isVip) {
      state.vipServed += 1;
      state.vipActiveOrder = false;
      const vipReward = 1500 * (state.boostRemaining > 0 ? 2 : 1);
      state.money += vipReward;
      sfx.playVip();
      showToast(`必吃榜评委赞不绝口！赏金 +${vipReward}元`);
      spawnFloatFx(slotX, 27, `★ 评委好评 +${vipReward}元`);
    } else {
      sfx.playCoin();
    }

    const nb = neighbors.find((n) => n.id === cust.neighborId);
    if (nb) nb.visits += 1;

    // Seat customer briefly at an empty courtyard table
    if (state.diners.length < TABLE_SEATS.length) {
      const seat = TABLE_SEATS[state.diners.length];
      const dinerObj = { name: cust.name, sprite: cust.sprite, isVip: cust.isVip, x: seat.x, y: seat.y };
      state.diners.push(dinerObj);
      renderDiners();
      setTimeout(() => {
        state.diners = state.diners.filter((d) => d !== dinerObj);
        renderDiners();
      }, 4800);
    }

    state.slots[slotIdx] = null;
    setTimeout(() => {
      if (!state.slots[slotIdx] && !state.vipActiveOrder) {
        state.slots[slotIdx] = createRandomOrder(false);
        renderCustomers();
        renderHudAndStations();
      }
    }, 1100);
  }

  renderCustomers();
  renderHudAndStations();
}

function findMatchingSlot(predicate) {
  // Prioritize most urgent matching customer
  let best = null;
  state.slots.forEach((cust, sIdx) => {
    if (!cust) return;
    cust.items.forEach((item, iIdx) => {
      if (!item.done && predicate(item)) {
        if (!best || cust.patience < best.patience) {
          best = { sIdx, iIdx, patience: cust.patience };
        }
      }
    });
  });
  return best;
}

function tryServeSpecificCustomer(slotIdx) {
  const cust = state.slots[slotIdx];
  if (!cust) return;

  // Try matching any currently ready item to this customer
  for (let i = 0; i < cust.items.length; i++) {
    const it = cust.items[i];
    if (it.done) continue;

    if (it.type === 'jianbing' && state.jianbingReady && state.jianbingReady.scallion === it.scallion) {
      state.jianbingReady = null;
      fulfillCustomerItem(slotIdx, i);
      return;
    }
    if (it.type === 'soymilk' && state.soymilkStock > 0) {
      state.soymilkStock -= 1;
      fulfillCustomerItem(slotIdx, i);
      return;
    }
    if (it.type === 'baozi' && state.steamerStock > 0) {
      state.steamerStock -= 1;
      fulfillCustomerItem(slotIdx, i);
      return;
    }
    if (it.type === 'tofu' && state.tofuReady === it.flavor) {
      state.tofuReady = null;
      fulfillCustomerItem(slotIdx, i);
      return;
    }
  }

  sfx.playClick();
  const needText = cust.items
    .filter((x) => !x.done)
    .map((x) => {
      if (x.type === 'jianbing') return x.scallion ? '加葱煎饼' : '免葱煎饼';
      if (x.type === 'soymilk') return '热豆浆';
      if (x.type === 'tofu') return x.flavor === 'salty' ? '咸卤豆腐脑' : '甜糖豆腐脑';
      return '鲜肉大包';
    })
    .join('、');
  showToast(`${cust.name} 正在等：${needText}`);
}

// Station Actions
function handleSteamerClick() {
  const match = state.steamerStock > 0 ? findMatchingSlot((it) => it.type === 'baozi') : null;
  if (match) {
    state.steamerStock -= 1;
    fulfillCustomerItem(match.sIdx, match.iIdx);
    return;
  }

  if (state.steamerCooking) return;
  if (state.steamerStock >= 3) {
    showToast('蒸笼已备满×3，暂无客人点鲜肉包');
    sfx.playClick();
    return;
  }

  state.steamerCooking = true;
  sfx.playCook();
  renderHudAndStations();
  const speedFactor = Math.max(0.55, 1 - (staff[0].level - 6) * 0.08);
  setTimeout(() => {
    state.steamerCooking = false;
    state.steamerStock = Math.min(3, state.steamerStock + 1);
    showToast('鲜肉大包出笼啦！');
    renderHudAndStations();
  }, 1100 * speedFactor);
}

function handleTofuClick() {
  const flavor = state.tofuReady || state.seasoning;
  const match = findMatchingSlot((it) => it.type === 'tofu' && it.flavor === flavor);

  if (match) {
    state.tofuReady = null;
    fulfillCustomerItem(match.sIdx, match.iIdx);
    return;
  }

  if (!state.tofuReady) {
    state.tofuReady = state.seasoning;
    sfx.playCook();
    const otherFlavor = state.seasoning === 'salty' ? 'sweet' : 'salty';
    const otherMatch = findMatchingSlot((it) => it.type === 'tofu' && it.flavor === otherFlavor);
    if (otherMatch) {
      showToast(`已舀好${state.seasoning === 'salty' ? '咸卤' : '甜糖'}豆腐脑（客人点的是另一种口味，可点清理重舀）`);
    } else {
      showToast(`已备好${state.seasoning === 'salty' ? '咸卤' : '甜糖'}豆腐脑`);
    }
    renderHudAndStations();
  } else {
    showToast('当前暂无客人需要这碗豆腐脑');
    sfx.playClick();
  }
}

function handleGriddleClick() {
  if (state.griddleCooking) return;
  if (state.jianbingReady !== null) {
    showToast('煎饼盘已有成品，先点击「煎饼盘」上餐或「清理」');
    sfx.playClick();
    return;
  }

  state.griddleCooking = true;
  state.griddleProgress = 0;
  sfx.playCook();
  renderHudAndStations();

  const speedMult = 1 + (staff[1].level - 5) * 0.12;
  const timer = setInterval(() => {
    state.griddleProgress = Math.min(100, state.griddleProgress + 10 * speedMult);
    el.progressGriddle.style.width = `${state.griddleProgress}%`;
    if (state.griddleProgress >= 100) {
      clearInterval(timer);
      state.griddleCooking = false;
      state.griddleProgress = 0;
      state.jianbingReady = { scallion: state.scallionPref };
      sfx.playClick();
      renderHudAndStations();
    }
  }, 85);
}

function handleJianbingClick() {
  if (!state.jianbingReady) {
    // Convenience: clicking empty plate starts cooking on griddle directly!
    handleGriddleClick();
    return;
  }

  const wantScallion = state.jianbingReady.scallion;
  const match = findMatchingSlot((it) => it.type === 'jianbing' && it.scallion === wantScallion);

  if (match) {
    state.jianbingReady = null;
    fulfillCustomerItem(match.sIdx, match.iIdx);
    return;
  }

  const oppositeMatch = findMatchingSlot((it) => it.type === 'jianbing' && it.scallion !== wantScallion);
  if (oppositeMatch) {
    sfx.playError();
    showToast(`客人要的是「${!wantScallion ? '加葱' : '免葱'}」煎饼，点上方药丸切换或点清理！`);
  } else {
    sfx.playClick();
    showToast('当前暂无客人点煎饼');
  }
}

function handleSoymilkClick() {
  const match = state.soymilkStock > 0 ? findMatchingSlot((it) => it.type === 'soymilk') : null;
  if (match) {
    state.soymilkStock -= 1;
    fulfillCustomerItem(match.sIdx, match.iIdx);
    return;
  }

  if (state.soymilkCooking) return;
  if (state.soymilkStock >= 3) {
    showToast('豆浆桶已满×3');
    sfx.playClick();
    return;
  }

  state.soymilkCooking = true;
  sfx.playCook();
  renderHudAndStations();
  setTimeout(() => {
    state.soymilkCooking = false;
    state.soymilkStock = Math.min(3, state.soymilkStock + 2);
    showToast('现磨热豆浆煮好啦 ×2！');
    renderHudAndStations();
  }, 1050);
}

function handleTrashClick() {
  if (state.jianbingReady || state.tofuReady) {
    state.jianbingReady = null;
    state.tofuReady = null;
    sfx.playClick();
    showToast('已清理台面成品');
    renderHudAndStations();
  } else {
    sfx.playClick();
    showToast('台面干干净净的！');
  }
}

// Modals
function closeModal() {
  el.modalBackdrop.classList.add('hidden');
}

function openModal(title, iconSvg, bodyHtml, bindFn) {
  el.modalTitle.textContent = title;
  el.modalTitleIcon.innerHTML = iconSvg;
  el.modalBody.innerHTML = bodyHtml;
  el.modalBackdrop.classList.remove('hidden');
  if (bindFn) bindFn();
}

function openDishesModal() {
  state.redDots.dishes = false;
  document.getElementById('dot-dishes').classList.add('hidden');

  const renderBody = () => {
    el.modalBody.innerHTML = dishes
      .map(
        (d, idx) => `
        <div class="modal-row-card">
          <div class="modal-row-avatar">${ICONS[d.iconKey === 'baozi' ? 'baoziDouble' : d.iconKey]}</div>
          <div class="modal-row-info">
            <div class="modal-row-title">
              <span>${d.name}</span>
              <span class="level-pill">Lv.${d.level}</span>
            </div>
            <div class="modal-row-desc">${d.desc}（单价 ${getDishPrice(d.id)}元）</div>
          </div>
          <button class="modal-action-btn" data-dish="${idx}" ${state.money < d.upgradeCost ? 'disabled' : ''}>
            升级<br>${formatMoney(d.upgradeCost)}
          </button>
        </div>
      `
      )
      .join('');

    el.modalBody.querySelectorAll('[data-dish]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const d = dishes[Number(btn.dataset.dish)];
        if (state.money < d.upgradeCost) return;
        state.money -= d.upgradeCost;
        d.level += 1;
        d.upgradeCost = Math.round(d.upgradeCost * 1.45);
        sfx.playCoin();
        showToast(`${d.name} 升至 Lv.${d.level}！`);
        renderBody();
        renderHudAndStations();
      });
    });
  };

  openModal('菜品研发', ICONS.dishes, '', renderBody);
}

function openStaffModal() {
  state.redDots.staff = false;
  document.getElementById('dot-staff').classList.add('hidden');

  const renderBody = () => {
    el.modalBody.innerHTML = staff
      .map(
        (s, idx) => `
        <div class="modal-row-card">
          <div class="modal-row-avatar"><img src="${s.avatar}" alt="${s.name}" /></div>
          <div class="modal-row-info">
            <div class="modal-row-title">
              <span>${s.name} · ${s.role}</span>
              <span class="level-pill">${s.level > 0 ? `Lv.${s.level}` : '待招募'}</span>
            </div>
            <div class="modal-row-desc">${s.bonusText}<br>${s.quote}</div>
          </div>
          <button class="modal-action-btn" data-staff="${idx}" ${state.money < s.upgradeCost ? 'disabled' : ''}>
            ${s.level === 0 ? '招募' : '培训'}<br>${formatMoney(s.upgradeCost)}
          </button>
        </div>
      `
      )
      .join('');

    el.modalBody.querySelectorAll('[data-staff]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const s = staff[Number(btn.dataset.staff)];
        if (state.money < s.upgradeCost) return;
        state.money -= s.upgradeCost;
        s.level += 1;
        s.upgradeCost = Math.round(s.upgradeCost * 1.5);
        sfx.playCoin();
        showToast(`${s.name} 升至 Lv.${s.level}！收益提升`);
        renderBody();
        renderHudAndStations();
      });
    });
  };

  openModal('店员管理', ICONS.staff, '', renderBody);
}

function openShopModal() {
  state.redDots.shop = false;
  document.getElementById('dot-shop').classList.add('hidden');

  const renderBody = () => {
    el.modalBody.innerHTML = shopUpgrades
      .map(
        (u, idx) => `
        <div class="modal-row-card">
          <div class="modal-row-avatar">${ICONS.shop}</div>
          <div class="modal-row-info">
            <div class="modal-row-title">
              <span>${u.name}</span>
              <span class="level-pill">Lv.${u.level}/${u.maxLevel}</span>
            </div>
            <div class="modal-row-desc">${u.effect}</div>
          </div>
          <button class="modal-action-btn" data-shop="${idx}" ${u.level >= u.maxLevel || state.money < u.upgradeCost ? 'disabled' : ''}>
            ${u.level >= u.maxLevel ? '已满级' : `装修<br>${formatMoney(u.upgradeCost)}`}
          </button>
        </div>
      `
      )
      .join('');

    el.modalBody.querySelectorAll('[data-shop]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const u = shopUpgrades[Number(btn.dataset.shop)];
        if (u.level >= u.maxLevel || state.money < u.upgradeCost) return;
        state.money -= u.upgradeCost;
        u.level += 1;
        u.upgradeCost = Math.round(u.upgradeCost * 1.6);
        sfx.playCoin();
        showToast(`${u.name} 装修升级成功！`);
        renderBody();
        renderHudAndStations();
      });
    });
  };

  openModal('店面装修', ICONS.shop, '', renderBody);
}

function openNeighborsModal() {
  state.redDots.neighbors = false;
  document.getElementById('dot-neighbors').classList.add('hidden');

  const html = neighbors
    .map(
      (n) => `
      <div class="modal-row-card">
        <div class="modal-row-avatar"><img src="${n.avatar}" alt="${n.name}" /></div>
        <div class="modal-row-info">
          <div class="modal-row-title">
            <span>${n.name}</span>
            <span class="level-pill">${n.tag} · 光顾 ${n.visits}次</span>
          </div>
          <div class="modal-row-desc">偏爱：${n.favorite}<br>${n.bio}</div>
        </div>
      </div>
    `
    )
    .join('');

  openModal('街坊图鉴', ICONS.neighbors, html);
}

function openVipModal() {
  sfx.playVip();
  if (!state.vipAvailable) {
    showToast('评委正在专心品尝您的手艺！');
    return;
  }

  const html = `
    <div class="vip-dialog-hero">
      <img src="assets/char-vip-critic.png" alt="必吃榜评委" />
      <h3 style="font-size:17px;font-weight:900">美食必吃榜 · 林评委微服私访</h3>
      <p style="font-size:12.5px;color:var(--ink-soft);line-height:1.45">
        “听说这条街的早餐摊烟火气十足，特地过来尝尝看！若能按时送上我点的招牌套餐，必给五星推荐并重金打赏！”
      </p>
      <div class="vip-order-preview">
        <div class="order-item">
          <div class="order-item-icon">${ICONS.jianbing}</div>
          <span class="order-item-tag tag-scallion">${ICONS.scallion}加葱</span>
        </div>
        <div class="order-item">
          <div class="order-item-icon">${ICONS.tofuBowl}</div>
          <span class="order-item-tag tag-salty">${ICONS.salty}咸卤</span>
        </div>
        <div class="order-item">
          <div class="order-item-icon">${ICONS.soymilkOrder}</div>
          <span class="order-item-tag">热豆浆</span>
        </div>
      </div>
      <button class="modal-action-btn" id="accept-vip-btn" style="padding:10px 26px;font-size:14px;margin-top:6px">
        立刻接待评委（奖 +1500元）
      </button>
    </div>
  `;

  openModal('必吃榜评委来访', ICONS.flame, html, () => {
    document.getElementById('accept-vip-btn').addEventListener('click', () => {
      state.vipAvailable = false;
      state.vipActiveOrder = true;
      state.slots[1] = createRandomOrder(true);
      closeModal();
      sfx.playServe();
      showToast('已接待评委！请尽快完成中间席位的评委订单！');
      renderCustomers();
      renderHudAndStations();
    });
  });
}

// Ambient Street Walkers along sidewalk
function initWalkers() {
  state.walkers = [
    { id: 'w1', sprite: 'assets/char-busker.png', x: 64, y: 74.2, dir: 1, speed: 3.1, note: true },
    { id: 'w2', sprite: 'assets/char-schoolgirl.png', x: 52, y: 76.2, dir: 1, speed: 3.8 },
    { id: 'w3', sprite: 'assets/char-headphones-boy.png', x: 74, y: 75.8, dir: -1, speed: 3.5 },
    { id: 'w4', sprite: 'assets/char-auntie.png', x: 89, y: 73.8, dir: -1, speed: 2.7 },
  ];

  el.streetWalkersLayer.innerHTML = state.walkers
    .map(
      (w) => `
      <div class="walker-actor ${w.dir < 0 ? 'facing-left' : ''}" id="walker-${w.id}" style="left:${w.x}%;top:${w.y}%">
        ${w.note ? '<span class="walker-note">♪</span>' : ''}
        <img src="${w.sprite}" alt="" />
      </div>
    `
    )
    .join('');
}

function updateWalkers(dt) {
  state.walkers.forEach((w) => {
    w.x += w.dir * w.speed * dt;
    if (w.x > 92) {
      w.x = 92;
      w.dir = -1;
    } else if (w.x < 34) {
      w.x = 34;
      w.dir = 1;
    }
    const node = document.getElementById(`walker-${w.id}`);
    if (node) {
      node.style.left = `${w.x}%`;
      node.classList.toggle('facing-left', w.dir < 0);
    }
  });
}

// Bind all interactive events
function bindEvents() {
  // Bottom Stations
  el.cardSteamer.addEventListener('click', handleSteamerClick);
  el.counterSteamerBadge.addEventListener('click', handleSteamerClick);
  el.cardTofu.addEventListener('click', handleTofuClick);
  el.cardGriddle.addEventListener('click', handleGriddleClick);
  el.cardJianbing.addEventListener('click', handleJianbingClick);
  el.cardSoymilk.addEventListener('click', handleSoymilkClick);
  el.counterSoymilkBadge.addEventListener('click', handleSoymilkClick);
  el.cardTrash.addEventListener('click', handleTrashClick);

  // Seasoning toggles
  el.pillSalty.addEventListener('click', () => {
    state.seasoning = 'salty';
    sfx.playClick();
    renderHudAndStations();
  });
  el.pillSweet.addEventListener('click', () => {
    state.seasoning = 'sweet';
    sfx.playClick();
    renderHudAndStations();
  });
  el.pillScallion.addEventListener('click', () => {
    state.scallionPref = !state.scallionPref;
    if (state.jianbingReady) {
      state.jianbingReady.scallion = state.scallionPref;
    }
    sfx.playClick();
    renderHudAndStations();
  });

  // Top HUD Actions
  el.attractBtn.addEventListener('click', () => {
    if (state.attractCooldown > 0) {
      showToast(`招揽冷却中（${Math.ceil(state.attractCooldown)}秒）`);
      return;
    }
    const cdReduction = (shopUpgrades[1].level - 4) * 1.2;
    state.attractCooldown = Math.max(5, 10 - cdReduction);
    sfx.playVip();

    let added = 0;
    state.slots.forEach((c, idx) => {
      if (!c) {
        state.slots[idx] = createRandomOrder(false);
        added += 1;
      } else {
        c.patience = Math.min(100, c.patience + 25);
      }
    });
    spawnFloatFx(50, 48, added > 0 ? '客似云来!' : '全员耐心 +25%');
    showToast(added > 0 ? `招揽来 ${added} 位新顾客！` : '热情吆喝，顾客耐心大增！');
    renderCustomers();
    renderHudAndStations();
  });

  el.boostBtn.addEventListener('click', () => {
    if (state.boostRemaining > 0) {
      showToast(`双倍加速生效中（剩余 ${Math.ceil(state.boostRemaining)}秒）`);
      return;
    }
    state.boostRemaining = 20;
    sfx.playVip();
    spawnFloatFx(80, 14, '收益 ×2 火力全开!');
    showToast('开启 20秒 双倍收益加速！');
    renderHudAndStations();
  });

  el.soundBtn.addEventListener('click', () => {
    const enabled = sfx.toggle();
    el.iconSound.innerHTML = enabled ? ICONS.soundOn : ICONS.soundOff;
    showToast(enabled ? '音效已开启' : '音效已静音');
  });

  el.moneyPill?.addEventListener('click', () => {
    sfx.playClick();
    showToast(`累计接待 ${state.totalServed} 单 · 评委好评 ${state.vipServed} 次`);
  });

  // VIP Banner
  el.vipBanner.addEventListener('click', openVipModal);

  // Side Menu Buttons
  document.getElementById('btn-dishes').addEventListener('click', () => { sfx.playClick(); openDishesModal(); });
  document.getElementById('btn-staff').addEventListener('click', () => { sfx.playClick(); openStaffModal(); });
  document.getElementById('btn-shop').addEventListener('click', () => { sfx.playClick(); openShopModal(); });
  document.getElementById('btn-neighbors').addEventListener('click', () => { sfx.playClick(); openNeighborsModal(); });

  // Staff interactive click
  el.staffGrandpa.addEventListener('click', () => {
    sfx.playClick();
    showToast('王大爷：鲜肉大包火候刚刚好！');
  });
  el.staffYoungChef.addEventListener('click', () => {
    sfx.playClick();
    showToast('阿杰：现摊杂粮煎饼，香酥掉渣！');
  });

  // Sleeping Cat Easter Egg
  el.catActor.addEventListener('click', () => {
    sfx.playMeow();
    const bonus = 88;
    state.money += bonus;
    state.catAwakeUntil = performance.now() + 2600;
    el.catActor.querySelector('img').src = 'assets/char-cat-awake.png';
    el.catActor.querySelector('.cat-zzz').style.opacity = '0';
    spawnFloatFx(16, 70, `喵~ +${bonus}元`);
    showToast('摸摸招财大橘，收获好运 +88元！');
    renderHudAndStations();
  });

  // Modal close
  el.modalCloseBtn.addEventListener('click', closeModal);
  el.modalBackdrop.addEventListener('click', (e) => {
    if (e.target === el.modalBackdrop) closeModal();
  });
}

// Main Game Loop
let lastTick = performance.now();
let vipRespawnTimer = 0;

function gameLoop(now) {
  const dt = Math.min(0.1, (now - lastTick) / 1000);
  lastTick = now;

  // Passive income
  state.money += getPassivePerSec() * dt;

  // Timers
  if (state.boostRemaining > 0) {
    state.boostRemaining = Math.max(0, state.boostRemaining - dt);
  }
  if (state.attractCooldown > 0) {
    state.attractCooldown = Math.max(0, state.attractCooldown - dt);
  }

  // Cat sleep recovery
  if (state.catAwakeUntil > 0 && now > state.catAwakeUntil) {
    state.catAwakeUntil = 0;
    el.catActor.querySelector('img').src = 'assets/char-cat.png';
    el.catActor.querySelector('.cat-zzz').style.opacity = '';
  }

  // VIP Respawn cycle if neither active nor waiting
  if (!state.vipAvailable && !state.vipActiveOrder) {
    vipRespawnTimer += dt;
    if (vipRespawnTimer > 38) {
      vipRespawnTimer = 0;
      state.vipAvailable = true;
      showToast('又有必吃榜评委路过啦！');
    }
  }

  // Customer patience drain (update bar smoothly every tick)
  let needsReRender = false;
  state.slots.forEach((cust, idx) => {
    if (!cust) return;
    cust.patience -= cust.drainRate * dt;
    if (cust.patience <= 0) {
      if (cust.isVip) {
        state.vipActiveOrder = false;
        showToast('评委等太久先走啦，下次再来微服私访~');
      }
      state.slots[idx] = null;
      needsReRender = true;
      setTimeout(() => {
        if (!state.slots[idx]) {
          state.slots[idx] = createRandomOrder(false);
          renderCustomers();
        }
      }, 1500);
    }
  });

  if (needsReRender) {
    renderCustomers();
  } else {
    // Update just patience widths in-place without re-creating DOM
    state.slots.forEach((cust, idx) => {
      if (!cust) return;
      const slotNode = el.customersLayer.querySelector(`.customer-slot.slot-${idx}`);
      if (!slotNode) return;
      const ratio = Math.max(0, Math.min(100, (cust.patience / cust.maxPatience) * 100));
      const bubble = slotNode.querySelector('.order-bubble');
      const fill = slotNode.querySelector('.patience-fill');
      if (bubble) bubble.classList.toggle('is-urgent', ratio <= 34);
      if (fill) {
        fill.style.width = `${ratio}%`;
        fill.style.background = ratio > 55 ? 'var(--green-bar)' : ratio > 32 ? 'var(--orange-bar)' : 'var(--red-bar)';
      }
    });
  }

  updateWalkers(dt);
  renderHudAndStations();
  requestAnimationFrame(gameLoop);
}

function init() {
  injectStaticIcons();
  seedInitialCustomers();
  initWalkers();
  renderCustomers();
  renderDiners();
  renderHudAndStations();
  bindEvents();
  requestAnimationFrame(gameLoop);
}

init();
