// 「사진」 위젯(꾸미기에서 켜는 카드): 기기에만 저장. 서버로 보내지 않는다.
// 큰 사진은 긴 변 1200px JPEG로 줄여 저장(localStorage 용량 안에 들게).
import { toast } from '../utils/toast.js';

const KEY = 'led-photo';
const MAX = 1200;

const read = () => { try { return localStorage.getItem(KEY); } catch { return null; } };

export function mountPhoto(el) {
  if (!el) return;
  const src = read();
  el.innerHTML = src
    ? `<figure class="photo-fig"><img src="${src}" alt="내가 고른 사진"></figure>
       <div class="photo-acts"><label class="photo-btn">바꾸기<input type="file" accept="image/*" hidden></label><button type="button" class="photo-btn" data-photo-clear>지우기</button></div>`
    : `<label class="photo-empty">
         <span>힘이 되는 사진 한 장을 골라 두세요</span><small>이 기기에만 저장됩니다</small>
         <span class="photo-btn">사진 고르기</span><input type="file" accept="image/*" hidden>
       </label>`;
  el.querySelector('input[type=file]')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const data = await shrink(file);
      localStorage.setItem(KEY, data);
      mountPhoto(el);
    } catch (err) {
      console.error('[photo]', err);
      toast('사진을 저장하지 못했습니다. 더 작은 사진으로 다시 골라 주세요.', 'error');
    }
  });
  el.querySelector('[data-photo-clear]')?.addEventListener('click', () => {
    try { localStorage.removeItem(KEY); } catch { /* 무시 */ }
    mountPhoto(el);
  });
}

function shrink(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const s = Math.min(1, MAX / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * s);
      c.height = Math.round(img.height * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('이미지를 읽을 수 없음')); };
    img.src = url;
  });
}
