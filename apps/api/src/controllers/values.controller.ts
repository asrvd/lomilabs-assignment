import {
  IdParams,
  ReviewValueBody,
  type ApiError,
  type ValueView,
} from "@lomi/shared"
import type { Request, Response } from "express"
import { parseOr400 } from "../lib/validate"
import { toReviewedValue } from "../mappers/values"
import * as valuesService from "../services/values.service"

const ValueController = {
  reviewValue: async (req: Request, res: Response<ValueView | ApiError>) => {
    const params = parseOr400(IdParams, req.params, res, "invalid_params")
    if (!params) return
    const body = parseOr400(ReviewValueBody, req.body, res)
    if (!body) return

    const result = await valuesService.applyReview(params.id, body)
    res.json(toReviewedValue(result))
  },
}

export default ValueController
