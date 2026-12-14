"""Check a named INDUS service on its loopback health port."""

import http.client
import json
import sys


def healthy(unit, port):
    expected = unit.removeprefix('indus-').removesuffix('-bot') if unit != 'indus-ops' else unit
    connection = http.client.HTTPConnection('127.0.0.1', port, timeout=3)
    try:
        connection.request('GET', '/healthz')
        with connection.getresponse() as response:
            if response.status != 200:
                return False
            data = json.loads(response.read(4097))
    except (OSError, http.client.HTTPException, ValueError):
        return False
    finally:
        connection.close()
    return isinstance(data, dict) and data.get('ok') is True and data.get('service') == expected


if __name__ == '__main__':
    sys.exit(0 if healthy(sys.argv[1], int(sys.argv[2])) else 1)
