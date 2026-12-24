// The blocks under these hats are what the Arduino generator puts in the sketch.
const PROGRAM_HATS = ['event_whenarduinobegin', 'event_whenarduinoloop', 'event_whenflagclicked'];

// Thing IoT device blocks run on the computer and have no board code.
const DEVICE_BLOCK_PREFIX = 'thingIot_';

/**
 * Why the workspace cannot be uploaded to a board, apart from a failing code generation.
 * @param {object} workspace The blocks workspace.
 * @returns {?('deviceBlocks'|'empty')} The reason, or null when there is a program to upload.
 */
const findUploadProblem = workspace => {
    if (workspace.getAllBlocks(false).some(block => block.type.startsWith(DEVICE_BLOCK_PREFIX))) {
        return 'deviceBlocks';
    }
    const hasProgram = workspace.getTopBlocks(false)
        .some(top => PROGRAM_HATS.includes(top.type) && top.getNextBlock());
    return hasProgram ? null : 'empty';
};

export default findUploadProblem;
