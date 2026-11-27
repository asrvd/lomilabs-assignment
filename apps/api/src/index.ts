import cors from "cors"
import express from "express"
import { errorHandler, notFound } from "./middleware/error-handler"
import routes from "./routes"

const port = Number(process.env.PORT ?? 4000)

const app = express()
app.disable("x-powered-by")

app.use(cors())
app.use(express.json())

app.use("/", routes)

app.use(notFound)
app.use(errorHandler)

const server = app.listen(port, () => {
  console.log(`api listening on :${port}`)
})

function shutdown(signal: string) {
  console.log(`api received ${signal}, shutting down`)
  server.close(() => process.exit(0))
}

process.on("SIGTERM", () => shutdown("SIGTERM"))
process.on("SIGINT", () => shutdown("SIGINT"))
