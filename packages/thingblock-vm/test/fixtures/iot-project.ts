// A saved project with Thing IoT blocks, as the editor writes it: "when green flag clicked, turn …" and
// "when … turns on, turn … on".
type Fields = Record<string, [string]>;

const block = (opcode: string, fields: Fields, extra: Record<string, unknown> = {}) => ({
    opcode,
    next: null as string | null,
    parent: null as string | null,
    inputs: {},
    fields,
    shadow: false,
    topLevel: false,
    ...extra
});

const top = {topLevel: true, x: 0, y: 0};

export const iotProject = ({lamp = 'den-rgb-1', button = 'cong-tac-2#1'} = {}) => JSON.stringify({
    targets: [{
        isStage: true,
        name: 'Stage',
        variables: {},
        lists: {},
        broadcasts: {},
        blocks: {
            flag: block('event_whenflagclicked', {}, {...top, next: 'first'}),
            first: block('thingIot_turn', {DEVICE: [lamp], STATE: ['on']}, {parent: 'flag'}),
            hat: block('thingIot_whenTurned', {DEVICE: [button], STATE: ['on']}, {...top, next: 'then'}),
            then: block('thingIot_turn', {DEVICE: [lamp], STATE: ['on']}, {parent: 'hat'}),
            clicked: block('thingIot_toggle', {DEVICE: [lamp]}, top),
            colour: block('thingIot_setColor', {LIGHT: [lamp]}, top)
        },
        comments: {},
        currentCostume: 0,
        costumes: [{
            assetId: 'cd21514d0531fdffb22204e0ec5ed84a',
            name: 'backdrop1',
            md5ext: 'cd21514d0531fdffb22204e0ec5ed84a.svg',
            dataFormat: 'svg',
            rotationCenterX: 240,
            rotationCenterY: 180
        }],
        sounds: []
    }],
    monitors: [],
    extensions: ['thingIot'],
    meta: {semver: '3.0.0'}
});
