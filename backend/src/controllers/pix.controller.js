import * as pixService from "../services/pix.service.js";

async function create(req, res, next) {
  try {
    const result = await pixService.registerPix(req.body);
    if (result?.error) {
      return res.status(result.returnData?.code === "23505" ? 409 : 400).json({
        error: "PIX could not be registered",
        details: "Check PIX and bank details",
        code: result.returnData?.code,
      });
    }

    return res.status(201).json(result.returnData);
  } catch (error) {
    // Task 11: say which field is invalid.
    if (error.code === "INVALID_INPUT") return res.status(400).json({ error: error.message });
    return next(error);
  }
}

async function list(req, res, next) {
  try {
    const { senderId, bank } = req.query;
    if (!senderId || !bank) {
      return res.status(400).json({ error: "senderId and bank are required" });
    }

    return res.json(await pixService.getPixBySenderBank(senderId, bank));
  } catch (error) {
    return next(error);
  }
}

async function patch(req, res, next) {
  try {
    const result = await pixService.updatePixKey(req.params.id, req.body);
    if (result?.error) {
      // Same as create: a key already registered is a conflict (409).
      return res.status(result.returnData?.code === "23505" ? 409 : 400).json({
        error: "PIX could not be updated",
        details: "Check PIX and bank details",
        code: result.returnData?.code,
      });
    }

    if (!result) {
      return res.status(404).json({ error: "PIX key not found" });
    }

    return res.json(result);
  } catch (error) {
    // Task 11: say which field is invalid.
    if (error.code === "INVALID_INPUT") return res.status(400).json({ error: error.message });
    return next(error);
  }
}

export { create, list, patch };
