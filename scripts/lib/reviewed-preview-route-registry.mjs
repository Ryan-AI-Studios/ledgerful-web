import ts from "typescript";

const maxRegistryBytes = 128 * 1024;
const maxRoutes = 2048;
const maxRouteLength = 512;
const registryNames = new Set(["indexableRoutes", "excludedRoutes"]);
const dynamicLedger = "/ledger/[txId]";
const routeSegment = "[A-Za-z0-9_-]+(?:\\.[A-Za-z0-9_-]+)*";
const staticRoute = new RegExp(`^/${routeSegment}(?:/${routeSegment})*$(?![\\s\\S])`);
const decoder = new TextDecoder("utf-8", { fatal: true });

function requireRegistry(condition, message) {
  if (!condition) throw new Error(`Reviewed Preview route registry: ${message}`);
}

function registryName(node) {
  return node && (ts.isIdentifier(node) || ts.isStringLiteral(node)) && registryNames.has(node.text);
}

function bindsRegistry(name) {
  if (ts.isIdentifier(name)) return registryNames.has(name.text);
  return name.elements.some((element) => ts.isBindingElement(element) && bindsRegistry(element.name));
}

function protectedDeclarations(source) {
  const found = new Map();
  for (const statement of source.statements) {
    if (ts.isExportDeclaration(statement)) {
      requireRegistry(statement.exportClause &&
        (ts.isNamespaceExport(statement.exportClause) ? !registryName(statement.exportClause.name) :
          !statement.exportClause.elements.some((element) =>
            registryName(element.name) || registryName(element.propertyName))),
      "route exports must not be aliased or re-exported");
    }
    if (ts.isImportDeclaration(statement) && statement.importClause) {
      const { name, namedBindings } = statement.importClause;
      requireRegistry(!registryName(name) && (!namedBindings ||
        (ts.isNamespaceImport(namedBindings) ? !registryName(namedBindings.name) :
          !namedBindings.elements.some((element) => registryName(element.name)))),
      "route declarations must not be imported");
    }
    if (!ts.isVariableStatement(statement)) {
      requireRegistry(!registryName(statement.name), "route names are reserved for literal declarations");
      continue;
    }
    const list = statement.declarationList;
    for (const declaration of list.declarations) {
      if (!bindsRegistry(declaration.name)) continue;
      requireRegistry(ts.isIdentifier(declaration.name), "route declarations must not use binding aliases");
      const name = declaration.name.text;
      requireRegistry(!found.has(name) && list.declarations.length === 1 &&
        (list.flags & ts.NodeFlags.BlockScoped) === ts.NodeFlags.Const &&
        statement.modifiers?.length === 1 && statement.modifiers[0].kind === ts.SyntaxKind.ExportKeyword &&
        !declaration.type && declaration.initializer,
      `expected one direct exported const declaration for ${name}`);
      found.set(name, declaration.initializer);
    }
  }
  return found;
}

function arrayLiteral(expression, name) {
  if (name === "excludedRoutes") {
    requireRegistry(expression && ts.isSatisfiesExpression(expression) && ts.isTypeOperatorNode(expression.type) &&
      expression.type.operator === ts.SyntaxKind.ReadonlyKeyword && ts.isArrayTypeNode(expression.type.type) &&
      ts.isTypeReferenceNode(expression.type.type.elementType) &&
      ts.isIdentifier(expression.type.type.elementType.typeName) &&
      expression.type.type.elementType.typeName.text === "ExcludedRoute" &&
      expression.type.type.elementType.typeArguments === undefined,
    "excludedRoutes must satisfy readonly ExcludedRoute[] directly");
    expression = expression.expression;
  }
  requireRegistry(expression && ts.isAsExpression(expression) && ts.isTypeReferenceNode(expression.type) &&
    ts.isIdentifier(expression.type.typeName) && expression.type.typeName.text === "const" &&
    expression.type.typeArguments === undefined && ts.isArrayLiteralExpression(expression.expression),
  `${name} must be a direct array literal with 'as const'`);
  return expression.expression.elements;
}

function routeText(node, excluded) {
  requireRegistry(node && ts.isStringLiteral(node), "each route must be a string literal");
  const { text } = node;
  requireRegistry(text.length <= maxRouteLength && (text === "/" ||
    staticRoute.test(text) || (excluded && text === dynamicLedger)),
  "route must be a canonical ASCII path");
  return text;
}

function excludedRoute(entry) {
  requireRegistry(ts.isObjectLiteralExpression(entry) && entry.properties.length === 2,
    "each excluded route must be a literal with route and reason");
  const fields = new Map();
  for (const property of entry.properties) {
    requireRegistry(ts.isPropertyAssignment(property) &&
      (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)) &&
      ["route", "reason"].includes(property.name.text) && !fields.has(property.name.text),
    "excluded routes must have distinct literal route and reason properties");
    fields.set(property.name.text, property.initializer);
  }
  const reason = fields.get("reason");
  requireRegistry(reason && ts.isStringLiteral(reason) && reason.text.trim().length > 0,
    "each excluded route requires a nonempty literal reason");
  return routeText(fields.get("route"), true);
}

export function parseReviewedPreviewRoutes(raw) {
  requireRegistry(raw instanceof Uint8Array && raw.byteLength > 0 && raw.byteLength <= maxRegistryBytes,
    "expected a bounded reviewed route registry blob");
  let source;
  try {
    source = ts.createSourceFile("routes.ts", decoder.decode(raw), ts.ScriptTarget.Latest, false, ts.ScriptKind.TS);
  } catch (error) {
    throw new Error("Reviewed Preview route registry: invalid UTF-8 or TypeScript source", { cause: error });
  }
  requireRegistry(source.parseDiagnostics.length === 0, "invalid TypeScript syntax");
  const declared = protectedDeclarations(source);
  const indexable = arrayLiteral(declared.get("indexableRoutes"), "indexableRoutes");
  const excluded = arrayLiteral(declared.get("excludedRoutes"), "excludedRoutes");
  requireRegistry(indexable.length > 0 && indexable.length + excluded.length <= maxRoutes,
    "invalid route count");
  const indexableRoutes = Array.from(indexable, (entry) => routeText(entry, false));
  const excludedRoutes = Array.from(excluded, excludedRoute);
  const routes = [...indexableRoutes, ...excludedRoutes];
  requireRegistry(new Set(routes.map((route) => route.toLowerCase())).size === routes.length,
    "duplicate or case-colliding route paths");
  return { indexableRoutes, excludedRoutes };
}
