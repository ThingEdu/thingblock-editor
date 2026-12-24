# Máy chủ giả Thing IoT

Máy chủ giả của id.thing.ai.vn để thử gói khối **Thing IoT** (`thingIot`) khi id.thing.ai.vn chưa có `/v1/iot/*`.
Hợp đồng ở đây là **đề xuất**, chưa chốt với id.thing.ai.vn. Cách ThingBlock lấy token đăng nhập cũng chưa chốt:
trang `/login` và `POST /v1/auth/login` chỉ có ở máy chủ giả.

## Chạy thử

```sh
node scripts/thing-iot-mock/mock.cjs     # cổng 4790, đổi bằng PORT=...
npm start                                # ThingBlock, cổng 8601
```

1. Mở <http://127.0.0.1:4790/>: bảng mô phỏng **Đèn RGB bàn 1** và **Công tắc 2 nút** (BLE mesh), có nhật ký lệnh.
2. Mở <http://localhost:8601/?thingIdServer=http://127.0.0.1:4790> (ThingBlock nhớ máy chủ này ở `localStorage`,
   khoá `thingId.server`; muốn về id.thing.ai.vn thì xoá khoá đó).
3. Bấm **Đăng nhập Thing ID** ở góc trên bên phải, đăng nhập trong cửa sổ bật ra. Đây là đăng nhập chung của
   ThingBlock (sau này dùng cả để lưu dự án); gói khối không có khối đăng nhập riêng.
4. Thêm phần mở rộng **Thing IoT**: menu thiết bị hiện ngay thiết bị của nhóm.

Tài khoản (mật khẩu đều là `123`):

| Tài khoản | Vai trò | Thấy gì |
|---|---|---|
| `hs01`, `hs02` | học sinh Lớp Maker 6A | đèn RGB + công tắc (nhóm Đèn thông minh), hoặc chỉ công tắc (nhóm Công tắc) |
| `hs09` | học sinh Lớp Maker 7B | chỉ đèn lớp 7B, không thấy thiết bị lớp 6A |
| `mentor` | mentor | cả hai lớp |

Trên bảng mô phỏng: bấm nút công tắc như người bấm tay (khối "khi … chuyển …" bắt được), "Rút điện" để thử thiết bị
mất kết nối, "Đặt lại" để về trạng thái đầu.


Đèn chỉ đổi sau khi bấm cờ xanh hoặc bấm vào khối; khối "khi … chuyển …" không chạy trước khi bấm cờ và sau khi bấm dừng.

## Hợp đồng đề xuất

Mọi trả lời có dạng `{"ok": true, "data": …}` hoặc `{"ok": false, "error": {"code", "message", "retryable"}}`,
giống `/v1/me` của id.thing.ai.vn. Mọi đường `/v1/*` cần `Authorization: Bearer <token>`.

| Đường dẫn | Trả về |
|---|---|
| `GET /v1/me` | `id`, `name`, `role`, `rogoLinked` |
| `GET /v1/iot/context` | `classes[]` (mỗi lớp có `location`, `groups[]`), `classId`, `groupId` đang dùng |
| `POST /v1/iot/context {classId, groupId?}` | đổi lớp/nhóm, trả context mới |
| `GET /v1/iot/devices` | thiết bị của nhóm đang dùng: `id`, `name`, `kind`, `transport`, `room`, `channels[]`, `capabilities[]` |
| `GET /v1/iot/states` | `states[id]`: `online`, `on{element}`, `brightness`, `mode`, `hue`, `saturation`, `kelvin` |
| `POST /v1/iot/devices/{id}/control` | một lệnh, trả `state` sau lệnh |

Lệnh: `power {element?, on}`, `toggle {element?}`, `brightness {value 0–100}`, `color {hue 0–360, saturation 0–100}`,
`color_temp {kelvin 2700–6500}`.

Lỗi: 401 `AUTH_REQUIRED`, 403 `FORBIDDEN`, 404 `DEVICE_NOT_FOUND` (cả thiết bị của nhóm khác, để không dò được),
409 `DEVICE_OFFLINE`, 422 `UNSUPPORTED_COMMAND`, 429 `RATE_LIMITED` (5 lệnh/giây mỗi thiết bị, 60 lệnh/phút mỗi học sinh).

Test của gói khối (`packages/thingblock-vm/test/unit/extension_thing_iot.ts`) chạy qua HTTP thật với máy chủ này.
