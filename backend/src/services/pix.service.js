import {
  getUserPixBySenderBank,
  insetPix,
  updatePix,
} from "../repositories/pix.repository.js";
import { validatePixInput } from "../utils/validation.js";

// The repositories take a callback but also return its result. Return their
// promise directly: a resolve-only `new Promise` wrapper would drop a thrown
// database error and leave the request pending forever.
async function registerPix(data) {
  validatePixInput(data, { creating: true }); // task 11: PIX key <= 140 characters
  return insetPix(data, (result) => result);
}

async function getPixBySenderBank(senderId, bank) {
  return getUserPixBySenderBank(senderId, bank);
}

async function updatePixKey(id, data) {
  validatePixInput(data, { creating: false });
  return updatePix(id, data, (result) => result);
}

export { getPixBySenderBank, registerPix, updatePixKey };
