'use strict';

const fs = require('fs');

function shouldRemapToEinval(targetPath, err) {
    if (!err || err.code !== 'EISDIR') return false;
    try {
        const st = fs.lstatSync(targetPath);
        return !st.isSymbolicLink();
    } catch {
        return false;
    }
}

const origReadlink = fs.readlink.bind(fs);
fs.readlink = function patchedReadlink(p, options, callback) {
    if (typeof options === 'function') {
        callback = options;
        options = undefined;
    }
    const cb = (err, linkString) => {
        if (shouldRemapToEinval(p, err)) {
            err.code = 'EINVAL';
            err.errno = -4071;
        }
        callback(err, linkString);
    };
    return options !== undefined ? origReadlink(p, options, cb) : origReadlink(p, cb);
};

const origReadlinkSync = fs.readlinkSync.bind(fs);
fs.readlinkSync = function patchedReadlinkSync(p, options) {
    try {
        return options !== undefined ? origReadlinkSync(p, options) : origReadlinkSync(p);
    } catch (err) {
        if (shouldRemapToEinval(p, err)) {
            err.code = 'EINVAL';
            err.errno = -4071;
        }
        throw err;
    }
};

if (fs.promises && typeof fs.promises.readlink === 'function') {
    const origPromisesReadlink = fs.promises.readlink.bind(fs.promises);
    fs.promises.readlink = async function patchedPromisesReadlink(p, options) {
        try {
            return await (options !== undefined ? origPromisesReadlink(p, options) : origPromisesReadlink(p));
        } catch (err) {
            if (shouldRemapToEinval(p, err)) {
                err.code = 'EINVAL';
                err.errno = -4071;
            }
            throw err;
        }
    };
}
