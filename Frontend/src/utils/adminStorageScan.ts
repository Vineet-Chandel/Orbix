import ts from 'typescript';

// Inspect syntax nodes rather than raw text: comments are trivia, whereas identifiers
// and literal property/key names remain visible, even with escaped spelling.
export function containsForbiddenAdminStorage(source: string): boolean {
    const file = ts.createSourceFile('admin.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const forbidden = /\b(localStorage|sessionStorage|orbix_token|document\.cookie)\b/;
    let found = false;
    function isDocument(node: ts.Expression): boolean {
        if (ts.isParenthesizedExpression(node)) return isDocument(node.expression);
        return (ts.isIdentifier(node) && node.text === "document")
            || (ts.isPropertyAccessExpression(node) && node.name.text === "document")
            || (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression) && node.argumentExpression.text === "document");
    }
    function visit(node: ts.Node) {
        if (ts.isIdentifier(node) || ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node)) {
            if (forbidden.test(node.text)) found = true;
        }
        if (ts.isPropertyAccessExpression(node) && node.name.text === 'cookie' && isDocument(node.expression)) found = true;
        if (ts.isElementAccessExpression(node) && isDocument(node.expression) && ts.isStringLiteralLike(node.argumentExpression) && node.argumentExpression.text === 'cookie') found = true;
        if (ts.isBindingElement(node) && (node.propertyName ?? node.name).getText(file) === 'cookie') found = true;
        if (!found) ts.forEachChild(node, visit);
    }
    visit(file);
    return found;
}
