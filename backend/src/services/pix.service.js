import {
  getUserPixBySenderBank,
  insetPix,
  updatePix,
} from "../repositories/pix.repository.js";

// The repositories take a callback but also return its result. Return their
// promise directly: a resolve-only `new Promise` wrapper would drop a thrown
// database error and leave the request pending forever.
function registerPix(data) {
  return insetPix(data, (result) => result);
}

async function getPixBySenderBank(senderId, bank) {
  return getUserPixBySenderBank(senderId, bank);
}

function updatePixKey(id, data) {
  return updatePix(id, data, (result) => result);
}

export { getPixBySenderBank, registerPix, updatePixKey };
