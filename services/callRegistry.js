// Who is currently in (or being rung for) a call: userId -> callId.
// Shared by 1:1 calls and group calls so a person is busy in only one of them at a time.
module.exports = new Map();
