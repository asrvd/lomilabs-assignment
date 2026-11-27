import type { Request, Response } from "express"

const HealthController = async function (_req: Request, res: Response) {
  res.status(200).json({
    status: "OK",
  })
}

export default HealthController
