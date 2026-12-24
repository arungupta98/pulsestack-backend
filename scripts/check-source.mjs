import { readFileSync, readdirSync } from "node:fs";
import ts from "typescript";

for (const path of readdirSync("src", { recursive: true })) {
  if (!path.endsWith(".ts") || path.startsWith("constants/")) continue;
  const file = ts.createSourceFile(path, readFileSync("src/" + path, "utf8"), ts.ScriptTarget.Latest, true);
  function report(node, message) {
    const { line } = file.getLineAndCharacterOfPosition(node.getStart(file));
    console.error(`src/${path}:${line + 1} ${message}`);
    process.exitCode = 1;
  }

  function visit(node) {
    if (ts.isImportDeclaration(node)) {
      if (
        path.startsWith("services/") &&
        /^(express$)|\/(routes|controllers|middlewares)\//.test(node.moduleSpecifier.text)
      ) {
        report(node, "Keep services independent of the HTTP layer.");
      }
      return;
    }
    if (ts.isStringLiteralLike(node) && /[a-z]/i.test(node.text) && !ts.isLiteralTypeNode(node.parent)) {
      const parent = node.parent;
      const structural =
        ts.isBinaryExpression(parent) &&
        (ts.isTypeOfExpression(parent.left) || parent.operatorToken.kind === ts.SyntaxKind.InKeyword);
      if (!structural && !ts.isExportDeclaration(parent) && !["true", "false"].includes(node.text)) {
        report(node, "Move application strings to src/constants.");
      }
    }
    if (
      ts.isTemplateExpression(node) &&
      [node.head, ...node.templateSpans.map((part) => part.literal)].some((part) => /[a-z]/i.test(part.text))
    ) {
      report(node, "Move the message or path builder to src/constants.");
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
}
