
/* SKYPAYKH Roblox Top Up frontend */
'use strict';

// Cloudflare Worker proxy configured for this store.
const SKYPAYKH_WORKER = 'https://skypaykh.nuthstore10.workers.dev';
const ROBLOX_API_PROXY = `${SKYPAYKH_WORKER}/lookup`;

let verifiedRobloxUser = null;
let selectedRobuxPackage = null;

// Prevent duplicate Telegram orders
let currentOrderKey = '';
let currentOrderId = '';
let orderRequestInProgress = false;

function openMenu() {
  document.getElementById('side-menu')?.classList.add('active');
}

function closeMenu() {
  document.getElementById('side-menu')?.classList.remove('active');
}

window.openMenu = openMenu;
window.closeMenu = closeMenu;

function setVisible(element, visible) {
  if (element) {
    element.style.display = visible
      ? (element.id === 'player-info' ? 'flex' : 'block')
      : 'none';
  }
}

function getValue(obj, paths) {
  for (const path of paths) {
    const value = path.split('.').reduce(
      (v, key) => v && v[key] !== undefined ? v[key] : undefined,
      obj
    );

    if (value !== undefined && value !== null && value !== '') {
      return value;
    }
  }

  return null;
}

function normalizeRobloxResponse(data) {
  const user =
    data?.user ||
    data?.data?.user ||
    data?.result?.user ||
    data?.data ||
    data?.result ||
    data;

  const avatar = getValue(data, [
    'avatarUrl',
    'avatar',
    'imageUrl',
    'thumbnailUrl',
    'data.avatarUrl',
    'data.avatar',
    'user.avatarUrl',
    'user.avatar',
    'result.avatarUrl',
    'result.avatar'
  ]);

  const nestedThumb = getValue(data, [
    'thumbnails.data.0.imageUrl',
    'thumbnail.data.0.imageUrl',
    'avatar.data.0.imageUrl'
  ]);

  return {
    id:
      getValue(user, ['id', 'userId', 'user_id']) ||
      getValue(data, ['userId', 'user_id', 'id']),

    username:
      getValue(user, ['name', 'username', 'userName']) ||
      getValue(data, ['username', 'name']),

    displayName:
      getValue(user, ['displayName', 'display_name']) ||
      getValue(data, ['displayName', 'display_name']),

    avatar:
      typeof avatar === 'string'
        ? avatar
        : (
          typeof nestedThumb === 'string'
            ? nestedThumb
            : getValue(avatar, ['imageUrl', 'url'])
        )
  };
}

async function lookupRobloxUser() {
  const input = document.getElementById('player-id');
  const button = document.getElementById('checkPlayerBtn');
  const loading = document.getElementById('loading');
  const errorBox = document.getElementById('lookupError');
  const info = document.getElementById('player-info');
  const verified = document.getElementById('verifiedMessage');

  const username = (input?.value || '').trim();

  verifiedRobloxUser = null;
  selectedRobuxPackage = null;

  currentOrderKey = '';
  currentOrderId = '';

  document.querySelectorAll('.package-card.selected')
    .forEach(card => card.classList.remove('selected'));

  document.getElementById('selectedPackage')
    ?.replaceChildren(document.createTextNode('មិនទាន់ជ្រើសរើស'));

  document.getElementById('selectedPrice')
    ?.replaceChildren(document.createTextNode('$0.00'));

  document.getElementById('summaryUsername')
    ?.replaceChildren(document.createTextNode('-'));

  setVisible(info, false);
  setVisible(verified, false);
  setVisible(errorBox, false);

  if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) {
    if (errorBox) {
      errorBox.textContent = 'សូមបញ្ចូល Username ត្រឹមត្រូវ (kimsswy)';
      setVisible(errorBox, true);
    }
    return;
  }

  setVisible(loading, true);

  if (button) {
    button.disabled = true;
    button.textContent = 'កំពុងស្វែងរក...';
  }

  try {
    const response = await fetch(ROBLOX_API_PROXY, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json'
      },
      body: JSON.stringify({ username })
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok || data.success === false || data.error) {
      throw new Error(
        data.message ||
        data.error?.message ||
        data.error ||
        'រកមិនឃើញ Roblox Username នេះទេ'
      );
    }

    const user = normalizeRobloxResponse(data);

    if (!user.id || !user.username) {
      throw new Error(
        'API បានឆ្លើយតប ប៉ុន្តែទិន្នន័យ Username/User ID មិនពេញលេញ។'
      );
    }

    verifiedRobloxUser = user;

    document.getElementById('player-name').textContent =
      user.displayName || user.username;

    document.getElementById('robloxUsername').textContent =
      user.username;

    document.getElementById('player-id-show').textContent =
      String(user.id);

    const avatarImg = document.getElementById('robloxAvatar');

    if (avatarImg) {
      avatarImg.src = user.avatar || 'assets/icons/player.png';

      avatarImg.onerror = () => {
        avatarImg.onerror = null;
        avatarImg.src = 'assets/icons/player.png';
      };
    }

    setVisible(info, true);
    setVisible(verified, true);

    const summaryUser = document.getElementById('summaryUsername');

    if (summaryUser) {
      summaryUser.textContent = user.username;
    }

    document.getElementById('packageSection')
      ?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  } catch (err) {
    if (errorBox) {
      errorBox.textContent = err.message.includes('Failed to fetch')
        ? 'ការពិនិត្យឈ្មោះកំពុងមានការរអាក់រអួល សូមរង់ចាំ ឬចុចម្ដងទៀត'
        : err.message;

      setVisible(errorBox, true);
    }

  } finally {
    setVisible(loading, false);

    if (button) {
      button.disabled = false;
      button.textContent = 'ស្វែងរកអ្នកប្រើប្រាស់';
    }
  }
}

function selectPackage(card) {
  if (!verifiedRobloxUser) {
    const errorBox = document.getElementById('lookupError');

    if (errorBox) {
      errorBox.textContent = 'សូមពិនិត្យ Roblox Username ជាមុនសិន';
      setVisible(errorBox, true);
    }

    document.getElementById('robloxLookup')
      ?.scrollIntoView({ behavior: 'smooth', block: 'center' });

    return;
  }

  document.querySelectorAll('.package-card')
    .forEach(item => item.classList.remove('selected'));

  card.classList.add('selected');

  selectedRobuxPackage = {
    name: card.dataset.name,
    price: Number(card.dataset.price)
  };

  // A different package needs a new order.
  currentOrderKey = '';
  currentOrderId = '';

  document.getElementById('selectedPackage').textContent =
    selectedRobuxPackage.name;

  document.getElementById('selectedPrice').textContent =
    `$${selectedRobuxPackage.price.toFixed(2)}`;
}

function closePaymentModal() {
  document.getElementById('khqrModal')?.classList.remove('active');

  if (typeof orderCheckTimer !== 'undefined') {
    clearInterval(orderCheckTimer);
  }
}

function showOrderResult(title, message) {
  const modal = document.getElementById('orderResultModal');

  if (!modal) return;

  document.getElementById('orderResultTitle').textContent = title;
  document.getElementById('orderResultMessage').textContent = message;

  modal.classList.add('show');
}

function closeOrderResult() {
  document.getElementById('orderResultModal')
    ?.classList.remove('show');
}

window.closeOrderResult = closeOrderResult;

// Continue payment:
// Show QR and automatically create a pending order for Telegram Admin.
async function beginPayment() {
  if (!verifiedRobloxUser) {
    alert('សូមបញ្ចូល Roblox Username ជាមុនសិន!');

    document.getElementById('robloxLookup')
      ?.scrollIntoView({ behavior: 'smooth' });

    return;
  }

  if (!selectedRobuxPackage) {
    alert('សូមជ្រើសរើសកញ្ចប់ Robux ជាមុនសិន');
    return;
  }

  const modal = document.getElementById('khqrModal');
  const qrImage = document.getElementById('khqrImage');
  const message = document.getElementById('orderStatusMessage');

  if (qrImage && !qrImage.getAttribute('src')) {
    qrImage.src =
      'https://res.cloudinary.com/fdvap2mv/image/upload/f_auto,q_auto/3183';
  }

  // Display QR immediately.
  modal?.classList.add('active');

  const orderKey =
    `${verifiedRobloxUser.id}|${selectedRobuxPackage.name}`;

  // Do not create the same order twice.
  if (currentOrderKey === orderKey && currentOrderId) {
    if (message) {
      message.style.display = 'block';
      message.style.color = '#15803d';
      message.textContent =
        `Order ${currentOrderId} បានផ្ញើទៅ Admin រួចហើយ។ សូមបង់ប្រាក់តាម QR។`;
    }

    return;
  }

  // Prevent repeated clicks while request is running.
  if (orderRequestInProgress) return;

  orderRequestInProgress = true;

  if (message) {
    message.style.display = 'block';
    message.style.color = '#168BFA';
    message.textContent =
      '⏳ កំពុងផ្ញើ Order ទៅ Telegram Admin...';
  }

  try {
    const response = await fetch(`${SKYPAYKH_WORKER}/order`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json'
      },
      body: JSON.stringify({
        username: verifiedRobloxUser.username,
        userId: String(verifiedRobloxUser.id),
        displayName: verifiedRobloxUser.displayName || '',
        packageName: selectedRobuxPackage.name,
        price: '$' + selectedRobuxPackage.price.toFixed(2)
      })
    });

    const result = await response.json().catch(() => ({}));

    if (
      !response.ok ||
      result.success === false ||
      !result.orderId
    ) {
      throw new Error(
        result.message || `HTTP ${response.status}`
      );
    }

    currentOrderKey = orderKey;
    currentOrderId = result.orderId;

    if (message) {
      message.style.display = 'block';
      message.style.color = '#15803d';

      message.textContent =
        `✓ Order ${result.orderId} បានផ្ញើទៅ Admin ជោគជ័យ។ សូមបង់ប្រាក់តាម QR ហើយរង់ចាំ Admin ផ្ទៀងផ្ទាត់។`;
    }

  } catch (error) {
    if (message) {
      message.style.display = 'block';
      message.style.color = '#dc2626';

      message.textContent =
        'ផ្ញើ Order មិនបានទេ៖ ' +
        error.message +
        '។ សូមចុច បន្តបង់ប្រាក់ ម្ដងទៀត។';
    }

  } finally {
    orderRequestInProgress = false;
  }
}

function initBanner() {
  const banner = document.getElementById('banner');
  const slider = document.querySelector('.banner-slider');

  if (!banner || !slider) {
    console.warn('Banner element not found');
    return;
  }

  const bannerImages = [
    'https://res.cloudinary.com/fdvap2mv/image/upload/f_auto,q_auto/3208',
    'https://res.cloudinary.com/fdvap2mv/image/upload/f_auto,q_auto/3210',
    'https://res.cloudinary.com/fdvap2mv/image/upload/f_auto,q_auto/3211'
  ];

  const dots = Array.from(document.querySelectorAll('.dot'));

  let current = 0;
  let timer = null;
  let startX = 0;
  let changing = false;

  function updateDots() {
    dots.forEach((dot, i) => {
      dot.classList.toggle('active', i === current);

      dot.setAttribute(
        'aria-current',
        i === current ? 'true' : 'false'
      );
    });
  }

  function showBanner(index) {
    if (changing) return;

    const next =
      (index + bannerImages.length) % bannerImages.length;

    if (next === current) return;

    changing = true;
    banner.style.opacity = '0';

    setTimeout(() => {
      current = next;
      banner.src = bannerImages[current];

      updateDots();

      banner.onload = () => {
        banner.style.opacity = '1';
        changing = false;
      };

      banner.onerror = () => {
        console.error('Banner image failed:', banner.src);
        banner.style.opacity = '1';
        changing = false;
      };

    }, 400);
  }

  function restartAuto() {
    clearInterval(timer);

    timer = setInterval(() => {
      showBanner(current + 1);
    }, 5000);
  }

  dots.forEach((dot, i) => {
    dot.addEventListener('click', () => {
      showBanner(i);
      restartAuto();
    });
  });

  slider.addEventListener('touchstart', event => {
    if (event.touches.length) {
      startX = event.touches[0].clientX;
    }
  }, { passive: true });

  slider.addEventListener('touchend', event => {
    if (!event.changedTouches.length) return;

    const dx =
      event.changedTouches[0].clientX - startX;

    if (Math.abs(dx) > 45) {
      showBanner(current + (dx < 0 ? 1 : -1));
      restartAuto();
    }
  }, { passive: true });

  banner.src = bannerImages[0];

  updateDots();
  restartAuto();
}

document.addEventListener('DOMContentLoaded', () => {
  initBanner();

  document.getElementById('checkPlayerBtn')
    ?.addEventListener('click', lookupRobloxUser);

  document.getElementById('player-id')
    ?.addEventListener('keydown', event => {
      if (event.key === 'Enter') {
        event.preventDefault();
        lookupRobloxUser();
      }
    });

  document.querySelectorAll('.package-card')
    .forEach(card => {
      card.addEventListener('click', () => selectPackage(card));
    });

  document.getElementById('payNow')
    ?.addEventListener('click', beginPayment);

  document.getElementById('closeKhqr')
    ?.addEventListener('click', closePaymentModal);

  document.getElementById('khqrModal')
    ?.addEventListener('click', event => {
      if (event.target.id === 'khqrModal') {
        closePaymentModal();
      }
    });
});

/* ===== SKYPAYKH WHITE SNOWFLAKES ❄️ ===== */

document.addEventListener('DOMContentLoaded', function () {
  if (document.querySelector('.snow-container')) return;

  const container = document.createElement('div');
  container.className = 'snow-container';

  Object.assign(container.style, {
    position: 'fixed',
    inset: '0',
    overflow: 'hidden',
    pointerEvents: 'none',
    zIndex: '9998'
  });

  document.body.appendChild(container);

  for (let i = 0; i < 35; i++) {
    const snow = document.createElement('span');

    snow.className = 'snow';
    snow.textContent = '❄️';

    snow.style.left = Math.random() * 100 + 'vw';
    snow.style.fontSize =
      (12 + Math.random() * 14) + 'px';

    snow.style.animationDuration =
      (6 + Math.random() * 10) + 's';

    snow.style.animationDelay =
      (Math.random() * 10) + 's';

    container.appendChild(snow);
  }
});

async function saveQrCode() {
  const img = document.getElementById('khqrImage');

  if (!img || !img.src) {
    alert('រកមិនឃើញរូប QR ទេ!');
    return;
  }

  try {
    const response = await fetch(img.src);

    if (!response.ok) {
      throw new Error('Download failed');
    }

    const blob = await response.blob();
    const url = URL.createObjectURL(blob);

    const link = document.createElement('a');

    link.href = url;
    link.download = 'SKYPAYKH-KHQR.png';

    document.body.appendChild(link);
    link.click();
    link.remove();

    setTimeout(() => URL.revokeObjectURL(url), 5000);

  } catch (error) {
    alert('មិនអាច Save QR បានទេ។ សូមពិនិត្យការភ្ជាប់រូប QR។');
  }
}

window.saveQrCode = saveQrCode;
