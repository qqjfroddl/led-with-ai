# led-push-tick — 폰 알림 발송 워커 (클라우드플레어)

인생관리 앱의 1분 알림 발송(`/api/push-tick`)을 버셀에서 클라우드플레어 Workers로 옮긴 것이다. (2026-12-16)

## 왜 옮겼나
- 수파베이스 pg_cron이 1분마다 부르는 이 함수 하나가 버셀 팀 CPU의 91%(지난 30일 7시간)를 썼다.
- 이것 때문에 버셀 무료 요금제 한도(4시간)를 넘겨 12/13 팀 전체가 정지됐다.
- 알림을 고르고 기록하는 로직은 `api/push-tick.js`의 `tick()`을 그대로 가져다 쓴다. 코드를 두 벌로 두지 않기 위해서다.

## 구조
```
수파베이스 pg_cron 'led-push-tick' (매분)
  → pg_net POST  Vault 'led_push_tick_url' 주소  (Bearer = Vault 'led_push_tick_secret')
  → 이 워커  → tick() → 수파베이스 REST 읽기·push_log 기록 → web-push 발송(fetch)
```
- 주소: https://led-push-tick.deeptactlearning.workers.dev/ (`GET /health`는 설정 누락만 보여 준다)
- 계정: 클라우드플레어 deeptactlearning@gmail.com
- 위치: 서울(aws:ap-northeast-2) 지정 — 수파베이스와 가깝게

## 환경값
| 이름 | 종류 | 설명 |
|---|---|---|
| `SUPABASE_URL` | vars | 수파베이스 주소 |
| `VAPID_SUBJECT` | vars | 웹 푸시 연락처 |
| `PUSH_TICK_SECRET` | secret | Vault `led_push_tick_secret`과 같은 값 |
| `SUPABASE_SECRET_KEY` | secret | 수파베이스 secret key `cloudflare_push_tick` (이 워커 전용) |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | secret | 앱 화면과 같은 VAPID 키 |

비밀값은 `wrangler secret put <이름>`에 파일로 넣는다. 화면에 찍지 않는다.

## 실행·배포
```bash
npm install
npm run dev      # 로컬(workerd)
npm run deploy   # 배포
npx wrangler tail led-push-tick   # 실제 호출 로그
```

## 되돌리기
수파베이스 SQL 편집기에서 Vault 주소 하나만 원래 버셀 주소로 바꾸면 바로 예전 상태가 된다.
```sql
select vault.update_secret((select id from vault.secrets where name = 'led_push_tick_url'), '<원래 버셀 주소>');
```
원래 주소(버셀 보호 우회값 포함)는 맥북 `~/.secrets/led-push-tick-url-vercel-rollback`에 있다. 버셀의 `api/push-tick.js`는 그대로 남겨 두었다.

## 확인
```sql
select status_code, left(content::text, 80), created from net._http_response order by created desc limit 5;
```
