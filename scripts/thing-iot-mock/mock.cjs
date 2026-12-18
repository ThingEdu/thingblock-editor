// Máy chủ giả của id.thing.ai.vn cho gói khối Thing IoT (thingIot).
//
// Đây là hợp đồng /v1/iot/* ĐỀ XUẤT, chưa phải API thật: id.thing.ai.vn chưa có /v1/iot/*, và chưa
// chốt cách ThingBlock lấy token đăng nhập. `POST /v1/auth/login` và trang /login chỉ có ở máy chủ giả.
//
// Thiết bị giả: một đèn RGB BLE mesh và một công tắc BLE mesh 2 nút, trong location của lớp, thuộc tài
// khoản Rogo của mentor. Học sinh thấy thiết bị qua nhóm (group) mà mentor đã ghép cho lớp.
//
// Không phụ thuộc gói ngoài. CommonJS để test của thingblock-vm (ts-node, CommonJS) require được.
// Chạy: node scripts/thing-iot-mock/mock.cjs   (cổng 4790, đổi bằng PORT=...)

'use strict';

const {randomBytes} = require('node:crypto');
const {readFileSync} = require('node:fs');
const {createServer} = require('node:http');
const path = require('node:path');

const page = name => readFileSync(path.join(__dirname, name), 'utf8');

/** 5 lệnh/giây mỗi thiết bị, 60 lệnh/phút mỗi học sinh (theo bản tóm tắt add-on). */
const LIMITS = {perDevicePerSecond: 5, perUserPerMinute: 60};

const ACCOUNTS = {
    hs01: {id: 'u-hs01', name: 'Minh An', role: 'student', password: '123', classIds: ['lop-6a']},
    hs02: {id: 'u-hs02', name: 'Bảo Ngọc', role: 'student', password: '123', classIds: ['lop-6a']},
    // Học sinh lớp khác: không được thấy thiết bị của lớp 6A.
    hs09: {id: 'u-hs09', name: 'Gia Huy', role: 'student', password: '123', classIds: ['lop-7b']},
    mentor: {id: 'u-mentor', name: 'Thầy Tuấn', role: 'mentor', password: '123', classIds: ['lop-6a', 'lop-7b']}
};

const CLASSES = [
    {
        id: 'lop-6a',
        name: 'Lớp Maker 6A',
        location: 'Làng Maker · Phòng Lab',
        groups: [
            {id: 'nhom-den', name: 'Nhóm Đèn thông minh', deviceIds: ['den-rgb-1', 'cong-tac-2']},
            {id: 'nhom-cong-tac', name: 'Nhóm Công tắc', deviceIds: ['cong-tac-2']}
        ]
    },
    {
        id: 'lop-7b',
        name: 'Lớp Maker 7B',
        location: 'FPT Shop Cầu Giấy',
        groups: [{id: 'nhom-7b', name: 'Nhóm 7B', deviceIds: ['den-7b']}]
    }
];

const DEVICES = [
    {
        id: 'den-rgb-1',
        name: 'Đèn RGB bàn 1',
        kind: 'light',
        transport: 'ble_mesh',
        room: 'Phòng Lab',
        channels: [{element: 0, label: 'Đèn'}],
        capabilities: ['power', 'brightness', 'color', 'color_temp']
    },
    {
        id: 'cong-tac-2',
        name: 'Công tắc 2 nút',
        kind: 'switch',
        transport: 'ble_mesh',
        room: 'Phòng Lab',
        channels: [{element: 1, label: 'Nút 1'}, {element: 2, label: 'Nút 2'}],
        capabilities: ['power']
    },
    {
        id: 'den-7b',
        name: 'Đèn lớp 7B',
        kind: 'light',
        transport: 'ble_mesh',
        room: 'Phòng 7B',
        channels: [{element: 0, label: 'Đèn'}],
        capabilities: ['power', 'brightness']
    }
];

const initialStates = () => ({
    'den-rgb-1': {online: true, on: {0: false}, brightness: 80, mode: 'color', hue: 200, saturation: 100, kelvin: 4000},
    'cong-tac-2': {online: true, on: {1: false, 2: false}},
    'den-7b': {online: true, on: {0: false}, brightness: 100}
});

const fail = (status, code, message, retryable = false) => ({status, body: {ok: false, error: {code, message, retryable}}});
const ok = data => ({status: 200, body: {ok: true, data}});

const clampInt = (value, min, max) => {
    const n = Number(value);
    if (!Number.isFinite(n)) return null;
    return Math.min(max, Math.max(min, Math.round(n)));
};

/**
 * Trạng thái và luật của máy chủ giả, tách khỏi HTTP để test gọi thẳng được.
 * @param {{now?: () => number}} [options] - `now` thay đồng hồ trong test giới hạn tốc độ.
 */
const createMock = (options = {}) => {
    const now = options.now ?? (() => Date.now());
    const sessions = new Map(); // token → {username, classId, groupId}
    let states = initialStates();
    let log = [];
    const deviceHits = new Map(); // deviceId → mốc thời gian các lệnh trong 1 s qua
    const userHits = new Map(); // username → mốc thời gian các lệnh trong 60 s qua

    const record = (who, text) => {
        log.unshift({t: now(), who, text});
        log = log.slice(0, 40);
    };

    const classesOf = account => CLASSES.filter(c => account.classIds.includes(c.id));

    const login = (username, password) => {
        const account = ACCOUNTS[String(username ?? '').trim().toLowerCase()];
        if (!account || account.password !== password) return fail(401, 'BAD_CREDENTIALS', 'Sai tên đăng nhập hoặc mật khẩu.');
        const token = randomBytes(16).toString('hex');
        const first = classesOf(account)[0];
        sessions.set(token, {username: String(username).trim().toLowerCase(), classId: first.id, groupId: first.groups[0].id});
        return ok({token});
    };

    const authed = authorization => {
        const token = /^Bearer (.+)$/.exec(authorization ?? '')?.[1];
        const session = token && sessions.get(token);
        if (!session) return {error: fail(401, 'AUTH_REQUIRED', 'Cần đăng nhập.')};
        return {session, account: ACCOUNTS[session.username]};
    };

    const groupOf = session => CLASSES.find(c => c.id === session.classId)?.groups.find(g => g.id === session.groupId);
    const visibleIds = session => groupOf(session)?.deviceIds ?? [];

    const me = auth => {
        if (auth.error) return auth.error;
        const {account} = auth;
        return ok({id: account.id, name: account.name, role: account.role, rogoLinked: true});
    };

    const context = auth => {
        if (auth.error) return auth.error;
        const {session, account} = auth;
        return ok({
            classes: classesOf(account).map(c => ({
                id: c.id, name: c.name, location: c.location,
                groups: c.groups.map(g => ({id: g.id, name: g.name}))
            })),
            classId: session.classId,
            groupId: session.groupId
        });
    };

    const setContext = (auth, body) => {
        if (auth.error) return auth.error;
        const {session, account} = auth;
        const klass = classesOf(account).find(c => c.id === (body?.classId ?? session.classId));
        if (!klass) return fail(403, 'FORBIDDEN', 'Em không thuộc lớp này.');
        const group = body?.groupId ? klass.groups.find(g => g.id === body.groupId) : klass.groups[0];
        if (!group) return fail(404, 'GROUP_NOT_FOUND', 'Không có nhóm này trong lớp.');
        session.classId = klass.id;
        session.groupId = group.id;
        return context(auth);
    };

    const devices = auth => {
        if (auth.error) return auth.error;
        const ids = visibleIds(auth.session);
        return ok({devices: DEVICES.filter(d => ids.includes(d.id))});
    };

    const statesOf = auth => {
        if (auth.error) return auth.error;
        const out = {};
        for (const id of visibleIds(auth.session)) out[id] = states[id];
        return ok({states: out});
    };

    // Giữ các mốc trong cửa sổ, trả true khi đã đủ giới hạn.
    const overLimit = (map, key, windowMs, max) => {
        const t = now();
        const hits = (map.get(key) ?? []).filter(h => t - h < windowMs);
        map.set(key, hits);
        if (hits.length >= max) return true;
        hits.push(t);
        return false;
    };

    const applyCommand = (device, state, command) => {
        const caps = device.capabilities;
        const elements = device.channels.map(c => String(c.element));
        const pick = element => {
            if (element === undefined || element === null) return elements;
            return elements.includes(String(element)) ? [String(element)] : null;
        };
        switch (command?.action) {
        case 'power':
        case 'toggle': {
            const targets = pick(command.element);
            if (!targets) return 'Thiết bị không có nút này.';
            const allOn = targets.every(e => state.on[e]);
            for (const e of targets) state.on[e] = command.action === 'power' ? command.on === true : !allOn;
            return null;
        }
        case 'brightness': {
            if (!caps.includes('brightness')) return 'Thiết bị không chỉnh được độ sáng.';
            const value = clampInt(command.value, 0, 100);
            if (value === null) return 'Độ sáng phải là số 0–100.';
            state.brightness = value;
            return null;
        }
        case 'color': {
            if (!caps.includes('color')) return 'Thiết bị không đổi màu được.';
            const hue = clampInt(command.hue, 0, 360);
            const saturation = clampInt(command.saturation ?? 100, 0, 100);
            if (hue === null || saturation === null) return 'Màu phải có hue 0–360, saturation 0–100.';
            Object.assign(state, {mode: 'color', hue, saturation});
            return null;
        }
        case 'color_temp': {
            if (!caps.includes('color_temp')) return 'Thiết bị không chỉnh nhiệt màu được.';
            const kelvin = clampInt(command.kelvin, 2700, 6500);
            if (kelvin === null) return 'Nhiệt màu phải là số 2700–6500 K.';
            Object.assign(state, {mode: 'white', kelvin});
            return null;
        }
        default:
            return 'Lệnh không hợp lệ.';
        }
    };

    const control = (auth, deviceId, command) => {
        if (auth.error) return auth.error;
        const {session, account} = auth;
        const device = DEVICES.find(d => d.id === deviceId);
        // Thiết bị ngoài nhóm trả 404 như thiết bị không có, để học sinh không dò được thiết bị lớp khác.
        if (!device || !visibleIds(session).includes(deviceId)) return fail(404, 'DEVICE_NOT_FOUND', 'Không có thiết bị này.');
        const state = states[deviceId];
        if (!state.online) return fail(409, 'DEVICE_OFFLINE', `${device.name} đang mất kết nối.`, true);
        if (overLimit(userHits, session.username, 60_000, LIMITS.perUserPerMinute)) {
            return fail(429, 'RATE_LIMITED', 'Em gửi quá 60 lệnh/phút.', true);
        }
        if (overLimit(deviceHits, deviceId, 1000, LIMITS.perDevicePerSecond)) {
            return fail(429, 'RATE_LIMITED', `${device.name} nhận tối đa 5 lệnh/giây.`, true);
        }
        const problem = applyCommand(device, state, command);
        if (problem) return fail(422, 'UNSUPPORTED_COMMAND', problem);
        record(account.name, `${device.name}: ${JSON.stringify(command)}`);
        return ok({state});
    };

    // ─── Bảng mô phỏng (không cần token): xem thiết bị, bấm nút công tắc như tay người, rút điện ───

    const simState = () => ({devices: DEVICES, states, log});

    const simPress = (deviceId, element) => {
        const state = states[deviceId];
        if (!state) return fail(404, 'DEVICE_NOT_FOUND', 'Không có thiết bị này.');
        const key = String(element ?? Object.keys(state.on)[0]);
        state.on[key] = !state.on[key];
        record('bấm tay', `${DEVICES.find(d => d.id === deviceId).name} nút ${key} → ${state.on[key] ? 'bật' : 'tắt'}`);
        return ok({state});
    };

    const simOnline = (deviceId, online) => {
        const state = states[deviceId];
        if (!state) return fail(404, 'DEVICE_NOT_FOUND', 'Không có thiết bị này.');
        state.online = online === true;
        record('mô phỏng', `${DEVICES.find(d => d.id === deviceId).name} ${state.online ? 'có kết nối lại' : 'mất kết nối'}`);
        return ok({state});
    };

    const reset = () => {
        states = initialStates();
        log = [];
        deviceHits.clear();
        userHits.clear();
        return ok({});
    };

    return {login, authed, me, context, setContext, devices, states: statesOf, control, simState, simPress, simOnline, reset};
};

// Origin của ThingBlock được gọi: dev server, bản web, webview Tauri.
const allowedOrigin = origin => {
    if (!origin) return null;
    if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return origin;
    if (/^(tauri:\/\/localhost|https?:\/\/tauri\.localhost)$/.test(origin)) return origin;
    if (/^https:\/\/[a-z0-9-]+\.vercel\.app$/.test(origin)) return origin;
    return null;
};

const readBody = req => new Promise(resolve => {
    let data = '';
    req.on('data', chunk => {
        data += chunk;
    });
    req.on('end', () => {
        try {
            resolve(data ? JSON.parse(data) : {});
        } catch {
            resolve(null);
        }
    });
});

/**
 * Máy chủ HTTP quanh createMock().
 * @param {{latencyMs?: number}} [options] - độ trễ giả của lệnh điều khiển (sóng BLE mesh).
 * @returns {{server: import('node:http').Server, mock: ReturnType<typeof createMock>}} máy chủ chưa listen.
 */
const createMockServer = (options = {}) => {
    const mock = createMock();
    const latencyMs = options.latencyMs ?? 150;
    const server = createServer(async (req, res) => {
        const url = new URL(req.url, 'http://mock');
        const origin = allowedOrigin(req.headers.origin);
        const headers = {'Cache-Control': 'no-store'};
        if (origin) {
            headers['Access-Control-Allow-Origin'] = origin;
            headers['Access-Control-Allow-Headers'] = 'Authorization, Content-Type';
            headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS';
            headers.Vary = 'Origin';
        }
        const send = ({status, body}) => {
            res.writeHead(status, {...headers, 'Content-Type': 'application/json; charset=utf-8'});
            res.end(JSON.stringify(body));
        };
        const html = text => {
            res.writeHead(200, {...headers, 'Content-Type': 'text/html; charset=utf-8'});
            res.end(text);
        };
        if (req.method === 'OPTIONS') {
            res.writeHead(origin ? 204 : 403, headers);
            res.end();
            return;
        }
        const route = url.pathname;
        const auth = () => mock.authed(req.headers.authorization);
        if (req.method === 'GET' && route === '/') return html(page('sim.html'));
        if (req.method === 'GET' && route === '/login') return html(page('login.html'));
        if (req.method === 'GET' && route === '/sim/state') return send(ok(mock.simState()));
        if (req.method === 'POST' && route === '/sim/press') {
            const body = await readBody(req);
            return send(mock.simPress(body?.deviceId, body?.element));
        }
        if (req.method === 'POST' && route === '/sim/online') {
            const body = await readBody(req);
            return send(mock.simOnline(body?.deviceId, body?.online));
        }
        if (req.method === 'POST' && route === '/sim/reset') return send(mock.reset());
        if (req.method === 'POST' && route === '/v1/auth/login') {
            const body = await readBody(req);
            return send(mock.login(body?.username, body?.password));
        }
        if (req.method === 'GET' && route === '/v1/me') return send(mock.me(auth()));
        if (req.method === 'GET' && route === '/v1/iot/context') return send(mock.context(auth()));
        if (req.method === 'POST' && route === '/v1/iot/context') return send(mock.setContext(auth(), await readBody(req)));
        if (req.method === 'GET' && route === '/v1/iot/devices') return send(mock.devices(auth()));
        if (req.method === 'GET' && route === '/v1/iot/states') return send(mock.states(auth()));
        const control = /^\/v1\/iot\/devices\/([^/]+)\/control$/.exec(route);
        if (req.method === 'POST' && control) {
            const body = await readBody(req);
            if (body === null) return send(fail(400, 'BAD_JSON', 'Thân yêu cầu không phải JSON.'));
            if (latencyMs > 0) await new Promise(r => setTimeout(r, latencyMs));
            return send(mock.control(auth(), decodeURIComponent(control[1]), body));
        }
        send(fail(404, 'NOT_FOUND', 'Không có đường dẫn này.'));
    });
    return {server, mock};
};

module.exports = {LIMITS, createMock, createMockServer};

if (require.main === module) {
    const port = Number(process.env.PORT ?? 4790);
    const {server} = createMockServer();
    server.listen(port, '127.0.0.1', () => {
        console.log(`Máy chủ giả id.thing.ai.vn: http://127.0.0.1:${port}  (bảng mô phỏng thiết bị)`);
        console.log(`Mở ThingBlock với ?thingIotServer=http://127.0.0.1:${port}`);
        console.log('Tài khoản: hs01 / 123 (học sinh 6A), hs09 / 123 (lớp khác), mentor / 123');
    });
}
