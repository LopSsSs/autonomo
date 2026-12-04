"""Valida un XML contra los XSD oficiales de la AEAT (copias en tests/verifactu/xsd).

Uso: python -I validar_xsd.py <esquema.xsd> <fichero.xml>
Si el XML es un sobre SOAP, se valida el primer hijo de <Body>.
El import de xmldsig (URL del W3C) se resuelve con la copia local para no depender de la red.
Imprime "OK" o los errores y sale con código 1.
"""
import os
import sys

from lxml import etree

DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "xsd")


class Resolver(etree.Resolver):
    def resolve(self, url, pubid, context):
        if url.endswith("xmldsig-core-schema.xsd"):
            return self.resolve_filename(os.path.join(DIR, "xmldsig-core-schema.xsd"), context)
        return None


def main() -> int:
    esquema, fichero = sys.argv[1], sys.argv[2]
    parser = etree.XMLParser(load_dtd=True, no_network=True)
    parser.resolvers.add(Resolver())
    xsd = etree.XMLSchema(etree.parse(os.path.join(DIR, esquema), parser))
    doc = etree.parse(fichero, etree.XMLParser(resolve_entities=False, no_network=True))
    raiz = doc.getroot()
    if raiz.tag.endswith("}Envelope"):
        body = next(c for c in raiz if c.tag.endswith("}Body"))
        raiz = next(iter(body))
    if xsd.validate(etree.ElementTree(raiz)):
        print("OK")
        return 0
    for err in xsd.error_log:
        print(f"{err.line}: {err.message}")
    return 1


if __name__ == "__main__":
    sys.exit(main())
