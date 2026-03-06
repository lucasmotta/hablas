import { copyFile, readFile, writeFile } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"

const currentFilePath = fileURLToPath(import.meta.url)
const rootDirectory = path.resolve(path.dirname(currentFilePath), "..")
const generatedTypesDirectory = path.join(rootDirectory, "types")
const VIRTUAL_TYPE_FILES = [
  "virtual-i18n.d.ts",
  "virtual-i18n-react.d.ts",
  "virtual-i18n-react-signals.d.ts",
]

const GENERATED_TYPE_FILES = ["index.d.ts", "runtime.d.ts", "vite.d.ts"]
const VIRTUAL_IMPORT_STATEMENT = 'import "./virtual-i18n"'

const ensureVirtualTypeImport = async (typeFilePath) => {
  const content = await readFile(typeFilePath, "utf8")
  const lines = content.split("\n")

  if (!lines.includes(VIRTUAL_IMPORT_STATEMENT)) {
    lines.unshift("", VIRTUAL_IMPORT_STATEMENT)
  }

  if (path.basename(typeFilePath) === "index.d.ts") {
    const firstExportLine = lines.findIndex((line) => line.startsWith("export "))
    if (firstExportLine >= 0 && firstExportLine < lines.length) {
      lines[firstExportLine] = lines[firstExportLine].replace("'./vite.js'", "'./vite'")
    }
  }

  await writeFile(typeFilePath, lines.join("\n"), "utf8")
}

const run = async () => {
  await Promise.all(
    VIRTUAL_TYPE_FILES.map(async (fileName) => {
      const sourcePath = path.join(rootDirectory, "src", "types", fileName)
      const targetPath = path.join(generatedTypesDirectory, fileName)
      await copyFile(sourcePath, targetPath)
    })
  )

  await Promise.all(
    GENERATED_TYPE_FILES.map(async (fileName) => {
      const typeFilePath = path.join(generatedTypesDirectory, fileName)
      await ensureVirtualTypeImport(typeFilePath)
    })
  )
}

await run()
