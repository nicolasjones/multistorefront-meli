// Pruebas de infra/vps/firewall-docker-user.sh (MSF-648) con binarios falsos en el PATH: nada toca el firewall real.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { chmod, mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const script = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'infra', 'vps', 'firewall-docker-user.sh');

async function entorno({ ufwActivo = false, sshd = 'port 22', ss = '', ipv6 = 'IPV6=yes', sleepFalso = false, confirmaEnSleep = false, ordenMalo = false, prependFalla = false, ipLocal = '100.64.0.1' } = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), 'fw-'));
  const bin = path.join(dir, 'bin');
  await mkdir(bin);
  const registro = path.join(dir, 'llamadas.log');
  const ufwDir = path.join(dir, 'etc-ufw');
  await mkdir(ufwDir);
  await writeFile(path.join(ufwDir, 'user.rules'), 'ORIGINAL\n');
  const defecto = path.join(dir, 'default-ufw');
  await writeFile(defecto, `${ipv6}\n`);
  const confirmacion = path.join(dir, 'confirmado');
  const falso = async (nombre, cuerpo = '') => {
    await writeFile(path.join(bin, nombre), `#!/bin/sh\necho "${nombre} $*" >> "${registro}"\n${cuerpo}\n`);
    await chmod(path.join(bin, nombre), 0o755);
  };
  // iptables falso con estado SOLO para los DROP de INPUT (-I/-C/-D): sirve para comprobar que no quedan copias colgadas; el resto solo se registra.
  const drops = path.join(dir, 'input-drops.txt');
  await writeFile(drops, '');
  await falso('iptables', `if [ "$1" = "-I" ] && [ "$2" = "INPUT" ]; then [ -n "$IPT_FALLA_SEGUNDO_I" ] && [ "$(wc -l < "${drops}")" -ge 1 ] && exit 1; echo "$5" >> "${drops}"
elif [ "$1" = "-C" ] && [ "$2" = "INPUT" ]; then grep -qx "$4" "${drops}" || exit 1
elif [ "$1" = "-D" ] && [ "$2" = "INPUT" ]; then n=$(grep -nx "$4" "${drops}" | head -1 | cut -d: -f1); [ -n "$n" ] || exit 1; sed -i "$n"d "${drops}"
fi
exit 0`);
  await falso('ip6tables', 'exit 0');
  await falso('iptables-save', 'echo "*filter"; echo ":DOCKER-USER - [0:0]"; echo "-A DOCKER-USER -j RETURN"; echo "COMMIT"');
  // iptables-restore y ip6tables-restore registran lo que reciben por stdin (la cadena se reemplaza de forma atómica por ahí).
  await falso('ip6tables-save', 'echo "*filter"; echo ":DOCKER-USER - [0:0]"; echo "-A DOCKER-USER -j RETURN"; echo "COMMIT"');
  await falso('iptables-restore', `cat >> "${registro}"\n[ -n "$IPT_RESTORE_FALLA" ] && exit 1\nexit 0`);
  await falso('ip6tables-restore', `cat >> "${registro}"`);
  // ufw falso con ESTADO, como el real: `prepend` inserta arriba (también con la lista vacía), `allow`/`deny` agregan al final y `status numbered` imprime las reglas numeradas
  // con el formato real (con duplicados `(v6)`). `ordenMalo` simula el desorden que reprodujo QA (las reglas de jobs quedan al revés).
  const estado = path.join(dir, 'ufw-estado.json');
  await writeFile(estado, '[]');
  await writeFile(path.join(bin, 'ufw'), `#!/usr/bin/env node
const fs = require('fs');
const a = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(registro)}, 'ufw ' + a.join(' ') + '\\n');
const estado = ${JSON.stringify(estado)};
const reglas = JSON.parse(fs.readFileSync(estado, 'utf8'));
const guardar = () => fs.writeFileSync(estado, JSON.stringify(reglas));
const descripcion = (r) => {
  const i = r.indexOf(' on ');
  const accion = r[0].toUpperCase() + ' IN';
  const iface = r.includes('on') ? r[r.indexOf('on') + 1] : null;
  const puerto = r.includes('port') ? r[r.indexOf('port') + 1] + '/tcp' : (/^[0-9]+\\/tcp$/.test(r[1] || '') ? r[1] : null);
  const origen = r.includes('from') ? r[r.indexOf('from') + 1] : 'Anywhere';
  return (puerto || 'Anywhere') + (iface ? ' on ' + iface : '') + '  ' + accion + '  ' + origen;
};
const cmd = a[0];
if (cmd === 'status') {
  if (a[1] === 'numbered') {
    console.log('Status: ${ufwActivo ? 'active' : 'inactive'}\\n\\n     To                         Action      From');
    reglas.forEach((r, n) => console.log('[' + String(n + 1).padStart(2) + '] ' + descripcion(r)));
    reglas.forEach((r, n) => console.log('[' + String(reglas.length + n + 1).padStart(2) + '] ' + descripcion(r).replace('  ', ' (v6)  ').replace(/Anywhere$/, 'Anywhere (v6)')));
  } else console.log('Status: ${ufwActivo ? 'active' : 'inactive'}');
} else if (cmd === 'prepend') {
  ${prependFalla ? "if (a.join(' ') === 'prepend deny in on br-jobs-pr') process.exit(1);" : ''}
  ${ordenMalo ? 'reglas.push(a.slice(1))' : 'reglas.unshift(a.slice(1))'}; guardar();
  fs.appendFileSync(${JSON.stringify(path.join(ufwDir, 'user.rules'))}, a.join(' ') + '\\n');
} else if (cmd === '--force' && a[1] === 'delete') {
  const objetivo = a.slice(2).join(' ');
  const i = reglas.findIndex((r) => r.join(' ') === objetivo);
  if (i >= 0) { reglas.splice(i, 1); guardar(); console.log('Rule deleted'); } else console.log('Could not delete non-existent rule');
} else if (cmd === 'allow' || cmd === 'deny') {
  reglas.push(a); guardar();
  fs.appendFileSync(${JSON.stringify(path.join(ufwDir, 'user.rules'))}, a.join(' ') + '\\n');
} else if (cmd === 'default') {
  fs.appendFileSync(${JSON.stringify(path.join(ufwDir, 'user.rules'))}, a.join(' ') + '\\n');
}
`);
  await chmod(path.join(bin, 'ufw'), 0o755);
  // id, ip y sshd son de solo lectura: no se registran (el registro mide lo que el script CAMBIA).
  const silencioso = async (nombre, cuerpo) => { await writeFile(path.join(bin, nombre), `#!/bin/sh\n${cuerpo}\n`); await chmod(path.join(bin, nombre), 0o755); };
  await silencioso('id', 'echo 0');
  await silencioso('ip', `case "$*" in *addr*) [ "$6" = "${ipLocal}" ] && echo "2: tailscale0    inet ${ipLocal}/32 scope global tailscale0";; *) echo "default via 10.0.0.1 dev ens3 proto dhcp";; esac; exit 0`);
  await silencioso('sshd', sshd === null ? 'exit 1' : `echo "${sshd}"`);
  await silencioso('ss', ss === null ? 'exit 1' : `cat <<'FIN'\n${ss}\nFIN`);
  if (sleepFalso) {
    // El `sleep` falso del temporizador espera a que la APLICACIÓN termine (el último paso es ip6tables-restore) y recién ahí «vence»: sin eso el rollback correría a mitad de aplicar.
    await writeFile(path.join(bin, 'sleep'), `#!/bin/sh\nfor i in $(seq 1 100); do grep -q 'ip6tables-restore' "${registro}" 2>/dev/null && break; /bin/sleep 0.1; done\n/bin/sleep 1\n${confirmaEnSleep ? `touch "${confirmacion}"` : ''}\nexit 0\n`);
    await chmod(path.join(bin, 'sleep'), 0o755);
  }
  return { drops, dir, bin, registro, ufwDir, defecto, confirmacion, estado, respaldo: path.join(dir, 'respaldo') };
}

const IP_DB = '100.64.0.1';
// Todas las invocaciones llevan --ip-db-deploy (es obligatorio) salvo que el test lo pase o pida omitirlo.
function correr(e, args, opciones = {}) {
  const { sinIp = false } = opciones;
  const conIp = sinIp || args.includes('--ip-db-deploy') ? args : [...args, '--ip-db-deploy', IP_DB];
  return spawnSync('bash', [script, ...conIp], {
    encoding: 'utf8',
    env: { ...(opciones.env || {}), PATH: `${e.bin}:${process.env.PATH}`, ARCHIVO_CONFIRMACION: e.confirmacion, DIR_RESPALDO: e.respaldo, UFW_DIR: e.ufwDir, UFW_DEFAULT: e.defecto, HOME: e.dir },
  });
}

const llamadas = async (e) => { try { return (await readFile(e.registro, 'utf8')).trim().split('\n'); } catch { return []; } };
const espera = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('sin --aplicar solo imprime el plan y no ejecuta ningún binario', async () => {
  const e = await entorno();
  const r = correr(e, ['--interfaz-externa', 'eth0']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(await llamadas(e), []);
  assert.match(r.stdout, /^# Plan \(no se ejecutó nada\)/);
  for (const puerto of ['22', '80', '443']) assert.match(r.stdout, new RegExp(`--ctorigdstport ${puerto} -j RETURN`));
  assert.match(r.stdout, /-A DOCKER-USER -i eth0 -j DROP/);
  assert.match(r.stdout, /ufw allow in on tailscale0/);
  for (const sensible of ['7634', '7635', '7636', '4301', '9300', '3000', '4305']) assert.doesNotMatch(r.stdout, new RegExp(`-i eth0 [^\\n]*ctorigdstport ${sensible}\\b`), `${sensible} no se abre desde la interfaz externa`);
  assert.ok(r.stdout.indexOf('ctorigdstport 443') < r.stdout.indexOf('-i eth0 -j DROP'));
  // Reemplazo atómico: un solo bloque *filter ... COMMIT con el flush DENTRO (nunca un `iptables -F` suelto).
  assert.match(r.stdout, /\*filter\n:DOCKER-USER - \[0:0\]\n-F DOCKER-USER\n[\s\S]*\nCOMMIT/);
  assert.doesNotMatch(r.stdout, /^iptables -F/m);
});

test('A3: las subredes de Docker llegan a los servicios del host (Postgres, Storage, SMTP) aunque `deny incoming`', async () => {
  const e = await entorno();
  const r = correr(e, ['--interfaz-externa', 'eth0']);
  for (const p of ['7634', '9300', '587', '8098']) assert.match(r.stdout, new RegExp(`ufw allow from 172\\.16\\.0\\.0/12 to any port ${p} proto tcp`));
  assert.ok(r.stdout.indexOf('ufw default deny incoming') < r.stdout.indexOf('ufw allow from 172.16.0.0/12'));
  const otra = correr(e, ['--interfaz-externa', 'eth0', '--subredes-docker', '10.250.0.0/16,172.30.0.0/16', '--puertos-host-desde-docker', '5432']);
  assert.match(otra.stdout, /ufw allow from 10\.250\.0\.0\/16 to any port 5432 proto tcp/);
  assert.match(otra.stdout, /ufw allow from 172\.30\.0\.0\/16 to any port 5432 proto tcp/);
  assert.doesNotMatch(otra.stdout, /port 7634/);
});

test('B6: varias interfaces externas: cada una con sus RETURN y su DROP', async () => {
  const e = await entorno();
  const r = correr(e, ['--interfaz-externa', 'eth0,eth1']);
  assert.match(r.stdout, /-A DOCKER-USER -i eth0 -j DROP/);
  assert.match(r.stdout, /-A DOCKER-USER -i eth1 -j DROP/);
  assert.match(r.stdout, /-i eth1 -p tcp -m conntrack --ctorigdstport 443 -j RETURN/);
  assert.match(correr(e, []).stdout, /Externas: ens3/);
});

test('validación de entradas: cada una inválida se rechaza con código 2 sin ejecutar nada (incluye nombres con guion inicial)', async () => {
  const e = await entorno();
  const invalidos = [
    ['--puertos-publicos', '80,443'],
    ['--puertos-publicos', '22;reboot'], ['--puertos-publicos', '22,,80'], ['--puertos-publicos', ',22'], ['--puertos-publicos', '22,'], ['--puertos-publicos', ''],
    ['--puertos-publicos', '22,70000'], ['--puertos-publicos', '22,0'],
    ['--puertos-host-desde-docker', '7634;ls'], ['--puertos-host-desde-docker', ''],
    ['--subredes-docker', '10.0.0.0/8;ls'], ['--subredes-docker', 'a.b'],
    ['--rollback-segundos', '29'], ['--rollback-segundos', '3601'], ['--rollback-segundos', 'x'], ['--rollback-segundos', '60;ls'],
    ['--interfaz-tailscale', 'ts0;rm -rf /'], ['--interfaz-tailscale', '-j'], ['--interfaz-externa', 'eth0 -j ACCEPT'], ['--interfaz-externa', '-j'], ['--interfaz-externa', 'eth0,-j'],
    ['--desconocido'],
  ];
  for (const args of invalidos) {
    const r = correr(e, ['--interfaz-externa', 'eth0', ...args]);
    assert.equal(r.status, 2, `${args.join(' ')}: ${r.stderr}`);
  }
  assert.deepEqual(await llamadas(e), []);
  for (const seg of ['30', '3600']) assert.equal(correr(e, ['--interfaz-externa', 'eth0', '--rollback-segundos', seg]).status, 0);
  assert.equal(correr(e, ['--interfaz-externa', 'eth0', '--puertos-publicos', '22,80,443,8443']).status, 0);
});

test('M3: el puerto real de sshd tiene que estar permitido; sin poder leerlo solo se avisa', async () => {
  const otroPuerto = await entorno({ sshd: 'port 2222' });
  const r = correr(otroPuerto, ['--interfaz-externa', 'eth0']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /el puerto 2222 y no está en --puertos-publicos/);
  assert.equal(correr(otroPuerto, ['--interfaz-externa', 'eth0', '--puertos-publicos', '2222,80,443']).status, 0);
  assert.equal(correr(otroPuerto, ['--interfaz-externa', 'eth0', '--puertos-publicos', '22,80,443,2222']).status, 0);
  // sshd con dos puertos: ambos deben estar
  const dos = await entorno({ sshd: 'port 22\nport 2200' });
  assert.equal(correr(dos, ['--interfaz-externa', 'eth0']).status, 2);
  assert.equal(correr(dos, ['--interfaz-externa', 'eth0', '--puertos-publicos', '22,2200,80']).status, 0);
  const ilegible = await entorno({ sshd: null });
  const a = correr(ilegible, ['--interfaz-externa', 'eth0']);
  assert.equal(a.status, 0);
  assert.match(a.stderr, /no pude leer los puertos de sshd/);
  assert.deepEqual(await llamadas(otroPuerto), []);
});

test('M5: sin IPV6=yes en ufw se aborta; con IPV6=yes pasa', async () => {
  const e = await entorno({ ipv6: 'IPV6=no' });
  const r = correr(e, ['--interfaz-externa', 'eth0']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /ufw no filtra IPv6/);
  const ok = await entorno({ ipv6: '# comentario\nIPV6=yes' });
  assert.equal(correr(ok, ['--interfaz-externa', 'eth0']).status, 0);
});

test('--aplicar: respalda primero, permite 22 antes de activar ufw y reemplaza DOCKER-USER por stdin de restore (v4 y v6)', async () => {
  const e = await entorno();
  const r = correr(e, ['--aplicar', '--interfaz-externa', 'eth0', '--rollback-segundos', '30']);
  assert.equal(r.status, 0, r.stderr);
  const l = await llamadas(e);
  const indice = (texto) => l.findIndex((x) => x.includes(texto));
  assert.ok(indice('iptables-save -t filter') === 0, 'el respaldo es lo primero');
  assert.ok(indice('ufw allow 22/tcp') !== -1 && indice('ufw allow 22/tcp') < indice('ufw --force enable'));
  assert.ok(indice('ufw allow from 172.16.0.0/12 to any port 7634') < indice('ufw --force enable'), 'las subredes de Docker se permiten antes de activar');
  assert.ok(l.includes('iptables-restore --noflush') && l.includes('ip6tables-restore --noflush'));
  assert.ok(l.filter((x) => x === '-F DOCKER-USER').length === 2, 'el flush va dentro del restore, para v4 y v6');
  assert.ok(!l.some((x) => x.startsWith('iptables -F')), 'nunca se vacía la cadena por fuera del restore atómico');
  assert.match(r.stdout, /touch .*confirmado/);
  const archivos = await readdir(e.respaldo);
  assert.ok(archivos.some((f) => f.startsWith('rollback-') && f.endsWith('.sh')) && archivos.some((f) => f.startsWith('ufw-')));
});

test('M2: el rollback restaura DOCKER-USER, /etc/ufw y el estado de ufw, y se ejecuta DESACOPLADO si no se confirma', async () => {
  const e = await entorno({ sleepFalso: true });
  const antes = Date.now();
  const r = correr(e, ['--aplicar', '--interfaz-externa', 'eth0', '--rollback-segundos', '30']);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(Date.now() - antes < 5000, 'el comando no queda bloqueado esperando al rollback (setsid + nohup, sin heredar stdout)');
  assert.match(r.stdout, /Rollback programado en 30s/);
  await espera(2500);
  const l = await llamadas(e);
  assert.ok(l.filter((x) => x === 'iptables-restore --noflush').length >= 2, `el rollback vuelve a llamar a restore --noflush: ${l.join(' | ')}`);
  assert.equal(await readFile(path.join(e.ufwDir, 'user.rules'), 'utf8'), 'ORIGINAL\n', 'lo que ufw escribió en /etc/ufw se revierte');
  assert.ok(l.includes('ufw --force disable'), 'ufw estaba inactivo: el rollback lo apaga');
});

test('el rollback NO se ejecuta si se confirma, y si ufw ya estaba activo hace reload en vez de disable', async () => {
  const confirmado = await entorno({ sleepFalso: true, confirmaEnSleep: true });
  correr(confirmado, ['--aplicar', '--interfaz-externa', 'eth0', '--rollback-segundos', '30']);
  await espera(2500);
  assert.equal((await llamadas(confirmado)).filter((x) => x === 'iptables-restore --noflush').length, 1, 'solo la aplicación, ningún rollback');
  assert.match(await readFile(path.join(confirmado.ufwDir, 'user.rules'), 'utf8'), /allow 22\/tcp/);
  const activo = await entorno({ sleepFalso: true, ufwActivo: true });
  correr(activo, ['--aplicar', '--interfaz-externa', 'eth0', '--rollback-segundos', '30']);
  await espera(2500);
  const l = await llamadas(activo);
  assert.ok(l.includes('ufw --force reload') && !l.includes('ufw --force disable'));
});

test('A3: un --chequeo que falla después de aplicar revierte AL INSTANTE y sale 1; uno que pasa no revierte', async () => {
  const falla = await entorno();
  const r = correr(falla, ['--aplicar', '--interfaz-externa', 'eth0', '--chequeo', 'true', '--chequeo', 'exit 1']);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /FALLÓ el chequeo posterior \(o superó 20s\): exit 1/);
  assert.match(r.stderr, /Rollback del firewall ejecutado/);
  assert.equal(await readFile(path.join(falla.ufwDir, 'user.rules'), 'utf8'), 'ORIGINAL\n');
  const pasa = await entorno({ sleepFalso: true, confirmaEnSleep: true });
  const ok = correr(pasa, ['--aplicar', '--interfaz-externa', 'eth0', '--chequeo', 'true', '--rollback-segundos', '30']);
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(await readFile(path.join(pasa.ufwDir, 'user.rules'), 'utf8'), /allow 22\/tcp/);
});

test('--aplicar sin root se rechaza', async () => {
  const e = await entorno();
  await writeFile(path.join(e.bin, 'id'), '#!/bin/sh\necho 1000\n');
  const r = correr(e, ['--aplicar', '--interfaz-externa', 'eth0']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /necesita root/);
  assert.deepEqual(await llamadas(e), []);
});

test('--sin-rollback (unidad systemd de arranque): aplica sin programar rollback ni pedir confirmación; el plan no cambia', async () => {
  const e = await entorno();
  const r = correr(e, ['--aplicar', '--sin-rollback', '--interfaz-externa', 'eth0']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Reglas aplicadas \(sin rollback\)/);
  assert.doesNotMatch(r.stdout, /Rollback programado|touch /);
  assert.ok((await llamadas(e)).includes('-A DOCKER-USER -i eth0 -j DROP'));
  assert.match(correr(await entorno(), ['--sin-rollback', '--interfaz-externa', 'eth0']).stdout, /^# Plan \(no se ejecutó nada\)/);
});

// ---- Revisión C+S del #1238 ----

test('A-1: las redes de jobs se aíslan por INTERFAZ: deny en ufw ANTES de los allow, anti-falsificación y DROP hacia tailnet, metadatos y red interna', async () => {
  const e = await entorno();
  const plan = correr(e, ['--interfaz-externa', 'eth0']).stdout;
  // Las reglas de jobs se aplican con `ufw prepend` en orden INVERSO: el último prepend (deny de PR) queda arriba de todo.
  const prepends = plan.split('\n').filter((l) => l.startsWith('ufw prepend '));
  assert.deepEqual(prepends, [
    'ufw prepend deny in on br-jobs-deploy',
    'ufw prepend allow in on br-jobs-deploy to any port 7636 proto tcp',
    'ufw prepend allow in on br-jobs-deploy to any port 7635 proto tcp',
    'ufw prepend deny in on br-jobs-pr',
  ]);
  assert.doesNotMatch(plan, /ufw insert/, 'ya no se usa `ufw insert N` (falla con ufw vacío)');
  assert.ok(plan.indexOf('ufw prepend deny in on br-jobs-pr') < plan.indexOf('ufw allow from 172.16.0.0/12'), 'las reglas de jobs preceden al allow amplio');
  assert.doesNotMatch(plan, /allow in on br-jobs-pr/, 'la red de PR no recibe ningún puerto del host');
  // Anti-falsificación: por cada puente solo sale tráfico con el origen de SU subred.
  assert.ok(plan.includes('-A DOCKER-USER -i br-jobs-pr ! -s 172.29.250.0/24 -j DROP'));
  assert.ok(plan.includes('-A DOCKER-USER -i br-jobs-deploy ! -s 172.29.251.0/24 -j DROP'));
  // Cada puente descarta tailscale0 y todos los rangos internos/especiales (B-6 de la ronda 2 incluye 192.0.0.0/24, 198.18.0.0/15 y 224.0.0.0/4).
  for (const b of ['br-jobs-pr', 'br-jobs-deploy']) {
    assert.ok(plan.includes(`-A DOCKER-USER -i ${b} -o tailscale0 -j DROP`), `${b} tailscale0`);
    for (const destino of ['169.254.0.0/16', '100.64.0.0/10', '10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', '192.0.0.0/24', '198.18.0.0/15', '224.0.0.0/4']) {
      assert.ok(plan.includes(`-A DOCKER-USER -i ${b} -d ${destino} -j DROP`), `${b} ${destino}`);
    }
  }
  // Orden: establecidas -> anti-spoof -> (excepciones de deploy) -> DROP de jobs -> RETURN de lo/tailscale/externas.
  const i = (t) => plan.indexOf(t);
  assert.ok(i('RELATED,ESTABLISHED') < i('! -s 172.29.250.0/24') && i('! -s 172.29.251.0/24') < i('--ctorigdst 100.64.0.1 --ctorigdstport 7635 -j RETURN') && i('--ctorigdst 100.64.0.1 --ctorigdstport 7635 -j RETURN') < i('-i br-jobs-pr -o tailscale0') && i('-i br-jobs-deploy -d 224.0.0.0/4 -j DROP') < i('-A DOCKER-USER -i lo -j RETURN'));
});

test('ALTA (QA): el deploy llega a la base publicada por Docker: RETURN por puerto original ANTES de los DROP, solo para la red de deploy y solo para los puertos listados', async () => {
  const e = await entorno();
  const plan = correr(e, ['--interfaz-externa', 'eth0']).stdout;
  for (const p of ['7635', '7636']) {
    const regla = `-A DOCKER-USER -i br-jobs-deploy -s 172.29.251.0/24 -p tcp -m conntrack --ctorigdst 100.64.0.1 --ctorigdstport ${p} -j RETURN`;
    assert.ok(plan.includes(regla), regla);
    assert.ok(plan.indexOf(regla) < plan.indexOf('-A DOCKER-USER -i br-jobs-deploy -d 172.16.0.0/12 -j DROP'), `el RETURN del puerto ${p} precede al DROP de 172.16/12`);
  }
  // Un puerto no listado NO tiene RETURN (7634 es el de DEV, que el deploy no migra); la red de PR no tiene ninguno.
  assert.ok(!plan.includes('--ctorigdstport 7634 -j RETURN') || !plan.includes('-i br-jobs-deploy -s 172.29.251.0/24 -p tcp -m conntrack --ctorigdst 100.64.0.1 --ctorigdstport 7634'));
  assert.ok(!/-i br-jobs-pr [^\n]*-j RETURN/.test(plan), 'ninguna excepción para la red de PR');
  const otro = correr(e, ['--interfaz-externa', 'eth0', '--puertos-db-deploy', '5432']).stdout;
  assert.ok(otro.includes('-i br-jobs-deploy -s 172.29.251.0/24 -p tcp -m conntrack --ctorigdst 100.64.0.1 --ctorigdstport 5432 -j RETURN'));
  assert.ok(!otro.includes('--ctorigdst 100.64.0.1 --ctorigdstport 7635 -j RETURN'));
});

test('MEDIA-2 (QA): el destino SSH del deploy: propio host por puerto en ufw, nodo de Tailscale por ip:puerto en DOCKER-USER', async () => {
  const e = await entorno();
  const base = correr(e, ['--interfaz-externa', 'eth0']).stdout;
  assert.ok(!base.includes('to any port 22 proto tcp') || !/allow in on br-jobs-deploy to any port 22/.test(base), 'sin flag no se abre el 22 a los jobs');
  const host = correr(e, ['--interfaz-externa', 'eth0', '--puertos-host-deploy', '22']).stdout;
  assert.match(host, /ufw prepend allow in on br-jobs-deploy to any port 22 proto tcp/);
  // En orden inverso: el deny de deploy se prepende PRIMERO (queda debajo) y el allow del 22 después (queda arriba).
  assert.ok(host.indexOf('ufw prepend deny in on br-jobs-deploy') < host.indexOf('ufw prepend allow in on br-jobs-deploy to any port 22'));
  const nodo = correr(e, ['--interfaz-externa', 'eth0', '--destinos-tailnet-deploy', '100.64.0.9:22,100.64.0.10:5432']).stdout;
  assert.ok(nodo.includes('-A DOCKER-USER -i br-jobs-deploy -s 172.29.251.0/24 -d 100.64.0.9 -p tcp --dport 22 -o tailscale0 -j RETURN'));
  assert.ok(nodo.includes('-d 100.64.0.10 -p tcp --dport 5432 -o tailscale0 -j RETURN'));
  assert.ok(nodo.indexOf('-d 100.64.0.9 -p tcp --dport 22') < nodo.indexOf('-i br-jobs-deploy -o tailscale0 -j DROP'), 'la excepción precede al DROP');
  assert.ok(!/-i br-jobs-pr [^\n]*-d 100\.64\.0\.9/.test(nodo), 'la red de PR no recibe destinos de tailnet');
  // Acotado POR PUERTO: la IP sola no vale.
  for (const malo of ['100.64.0.9', '100.64.0.9:', '100.64.0.9:0', '100.64.0.9:70000', '100.64.0.9:22:1', ':22', 'abc:22', '100.64.0.9:2a']) {
    assert.equal(correr(e, ['--interfaz-externa', 'eth0', '--destinos-tailnet-deploy', malo]).status, 2, malo);
  }
});

test('A-1: parámetros de redes y puentes: se respetan, se validan y no pueden coincidir', async () => {
  const e = await entorno();
  const otro = correr(e, ['--interfaz-externa', 'eth0', '--subred-jobs-pr', '10.77.0.0/24', '--subred-jobs-deploy', '10.78.0.0/24', '--bridge-jobs-pr', 'brp', '--bridge-jobs-deploy', 'brd', '--puertos-db-deploy', '5432']).stdout;
  assert.match(otro, /ufw prepend deny in on brp/);
  assert.match(otro, /ufw prepend allow in on brd to any port 5432 proto tcp/);
  assert.ok(otro.includes('-i brp ! -s 10.77.0.0/24 -j DROP') && otro.includes('-i brd ! -s 10.78.0.0/24 -j DROP'));
  assert.doesNotMatch(otro, /172\.29\.25|br-jobs/);
  for (const malo of [['--subred-jobs-pr', '10.0.0.0/24;ls'], ['--subred-jobs-pr', 'x'], ['--subred-jobs-pr', '10.0.0.0'], ['--subred-jobs-deploy', '/24'], ['--subred-jobs-deploy', '10.0.0.0/'],
    ['--subred-jobs-pr', '172.29.251.0/24'], ['--puertos-db-deploy', '7635;x'], ['--puertos-db-deploy', ''], ['--puertos-host-deploy', '22;x'],
    ['--bridge-jobs-pr', '-x'], ['--bridge-jobs-pr', 'a b'], ['--bridge-jobs-pr', 'x'.repeat(16)], ['--bridge-jobs-deploy', 'br-jobs-pr'], ['--bridge-jobs-deploy', 'a;b']]) {
    assert.equal(correr(e, ['--interfaz-externa', 'eth0', ...malo]).status, 2, malo.join(' '));
  }
  assert.equal(correr(e, ['--interfaz-externa', 'eth0', '--bridge-jobs-pr', 'x'.repeat(15)]).status, 0, 'frontera: 15 caracteres vale');
  assert.deepEqual(await llamadas(e), []);
});

test('A-1: las reglas de jobs son IPv4: el DOCKER-USER de IPv6 no las lleva', async () => {
  const e = await entorno();
  correr(e, ['--aplicar', '--interfaz-externa', 'eth0', '--rollback-segundos', '30']);
  const registro = await readFile(e.registro, 'utf8');
  const bloques = registro.split('*filter').slice(1);
  assert.equal(bloques.length, 2, 'un bloque para v4 y otro para v6');
  assert.ok(bloques[0].includes('br-jobs-pr') && bloques[0].includes('172.29.250.0/24') && !bloques[1].includes('172.29.25'), 'las redes (IPv4) no aparecen en el bloque IPv6');
});

test('MEDIA-B (QA): con ufw VACÍO el orden final es deny PR, allow deploy..., deny deploy y la verificación pasa', async () => {
  const e = await entorno();
  const r = correr(e, ['--aplicar', '--interfaz-externa', 'eth0', '--puertos-host-deploy', '22', '--rollback-segundos', '30']);
  assert.equal(r.status, 0, r.stderr);
  const reglas = JSON.parse(await readFile(e.estado, 'utf8'));
  const texto = reglas.map((x) => x.join(' '));
  // De arriba hacia abajo: lo primero son las reglas de jobs y en ESTE orden.
  assert.deepEqual(texto.slice(0, 5), [
    'deny in on br-jobs-pr',
    'allow in on br-jobs-deploy to any port 7635 proto tcp',
    'allow in on br-jobs-deploy to any port 7636 proto tcp',
    'allow in on br-jobs-deploy to any port 22 proto tcp',
    'deny in on br-jobs-deploy',
  ]);
  const primerAllowAmplio = texto.findIndex((x) => x.startsWith('allow from 172.16.0.0/12'));
  assert.ok(primerAllowAmplio > 4, 'los allow amplios quedan DEBAJO de las reglas de jobs');
  assert.ok(!r.stderr.includes('verificación'), r.stderr);
});

test('MEDIA-B (QA): si el orden de ufw queda mal (como en el hallazgo) la verificación lo detecta, revierte y sale 1', async () => {
  const e = await entorno({ ordenMalo: true });
  const r = correr(e, ['--aplicar', '--interfaz-externa', 'eth0', '--puertos-host-deploy', '22', '--rollback-segundos', '30']);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /FALLÓ la verificación del orden de las reglas de ufw: se revierte/);
  assert.match(r.stderr, /DEBAJO|debajo|falta/);
  assert.match(r.stderr, /Rollback del firewall ejecutado/);
  assert.equal(await readFile(path.join(e.ufwDir, 'user.rules'), 'utf8'), 'ORIGINAL\n', 'se restauró /etc/ufw');
  const l = await llamadas(e);
  assert.ok(!l.some((x) => x.includes('-A DOCKER-USER -i br-jobs-deploy')), 'no llegó a aplicar DOCKER-USER');
});

test('MEDIA-B: el ufw falso reproduce el desorden real si se usara `insert` con la lista vacía (documenta por qué se usa prepend)', async () => {
  const texto = await readFile(script, 'utf8');
  assert.ok(!/"\$UFW" insert|\$UFW insert/.test(texto), 'el script no usa `ufw insert`');
  assert.match(texto, /ufw_c prepend/);
  assert.match(texto, /Invalid position/);
});

test('MEDIA-A (C+S): --ip-db-deploy es OBLIGATORIO y acota el RETURN al destino ORIGINAL (ctorigdst); inválida o sin él, error', async () => {
  const e = await entorno();
  const sin = correr(e, ['--interfaz-externa', 'eth0'], { sinIp: true });
  assert.equal(sin.status, 2);
  assert.match(sin.stderr, /falta --ip-db-deploy/);
  for (const mala of ['', '0.0.0.0', '10.0.0.0/8', '100.64.0.0/10', '256.1.1.1', '1.2.3', '1.2.3.4.5', 'abc', '127.0.0.1', '224.0.0.1', '255.255.255.255', '0.1.2.3', '1.2.3.4;ls', '-1.2.3.4', ' 1.2.3.4']) {
    const r = correr(e, ['--interfaz-externa', 'eth0', '--ip-db-deploy', mala], { sinIp: true });
    assert.equal(r.status, 2, `«${mala}»`);
  }
  assert.deepEqual(await llamadas(e), []);
  // Válidas (frontera: 223.x es unicast; 1.0.0.1).
  for (const buena of ['100.64.0.1', '203.0.113.7', '223.255.255.254', '1.0.0.1', '10.1.1.1']) assert.equal(correr(e, ['--interfaz-externa', 'eth0', '--ip-db-deploy', buena], { sinIp: true }).status, 0, buena);
  const plan = correr(e, ['--interfaz-externa', 'eth0', '--ip-db-deploy', '203.0.113.7']).stdout;
  for (const p of ['7635', '7636']) assert.ok(plan.includes(`-i br-jobs-deploy -s 172.29.251.0/24 -p tcp -m conntrack --ctorigdst 203.0.113.7 --ctorigdstport ${p} -j RETURN`));
  assert.ok(!plan.includes('--ctorigdst 100.64.0.1'), 'solo la IP indicada');
  // Cada RETURN de base lleva --ctorigdst (ninguno sin acotar) y la red de PR nunca tiene RETURN.
  const retornos = plan.split('\n').filter((l) => l.includes('-i br-jobs-deploy') && l.includes('--ctorigdstport') && l.endsWith('-j RETURN'));
  assert.equal(retornos.length, 2);
  for (const l of retornos) assert.ok(l.includes('--ctorigdst 203.0.113.7 '), l);
  assert.ok(!/-i br-jobs-pr [^\n]*-j RETURN/.test(plan));
});

test('B-2 (C+S): el DOCKER-USER de IPv6 descarta todo lo que venga de los puentes de jobs', async () => {
  const e = await entorno();
  correr(e, ['--aplicar', '--interfaz-externa', 'eth0', '--rollback-segundos', '30']);
  const registro = await readFile(e.registro, 'utf8');
  const bloques = registro.split('*filter').slice(1);
  assert.equal(bloques.length, 2);
  assert.ok(bloques[1].includes('-A DOCKER-USER -i br-jobs-pr -j DROP') && bloques[1].includes('-A DOCKER-USER -i br-jobs-deploy -j DROP'));
  assert.ok(!bloques[0].includes('-A DOCKER-USER -i br-jobs-pr -j DROP'), 'en IPv4 las reglas son más finas');
  // Orden en v6: después de las establecidas y antes de los RETURN de lo/tailscale.
  assert.ok(bloques[1].indexOf('RELATED,ESTABLISHED') < bloques[1].indexOf('-i br-jobs-pr -j DROP') && bloques[1].indexOf('-i br-jobs-deploy -j DROP') < bloques[1].indexOf('-i lo -j RETURN'));
});

test('B-4 (C+S): el encabezado declara que --puertos-host-deploy abre el puerto en TODAS las IPs locales', async () => {
  const texto = await readFile(script, 'utf8');
  assert.match(texto, /abre el puerto en TODAS las IPs locales del host/);
  assert.match(texto, /--ip-db-deploy <ip-del-postgres-publicado>/);
});

test('M-2: los puertos de sshd salen de sshd -T Y de lo que de verdad escucha (ssh.socket); todos deben estar permitidos', async () => {
  const escucha = (puerto) => `LISTEN 0 128 0.0.0.0:${puerto} 0.0.0.0:* users:(("sshd",pid=10,fd=3))\nLISTEN 0 4096 0.0.0.0:7634 0.0.0.0:* users:(("docker-proxy",pid=11,fd=4))`;
  // sshd -T dice 22 pero el socket escucha en 2222 (ssh.socket): se exige 2222.
  const socket = await entorno({ sshd: 'port 22', ss: escucha(2222) });
  const r = correr(socket, ['--interfaz-externa', 'eth0']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /puerto 2222/);
  assert.equal(correr(socket, ['--interfaz-externa', 'eth0', '--puertos-publicos', '22,2222,80,443']).status, 0);
  // Al revés: sshd -T dice 2200 y el socket escucha en 22.
  const alReves = await entorno({ sshd: 'port 2200', ss: escucha(22) });
  assert.equal(correr(alReves, ['--interfaz-externa', 'eth0']).status, 2);
  assert.equal(correr(alReves, ['--interfaz-externa', 'eth0', '--puertos-publicos', '22,2200,80']).status, 0);
  // Un puerto que no es de sshd (docker-proxy 7634) no se exige público.
  const solo22 = await entorno({ sshd: 'port 22', ss: escucha(22) });
  assert.equal(correr(solo22, ['--interfaz-externa', 'eth0']).status, 0);
  // Dirección IPv6 `[::]:22` también se interpreta.
  const v6 = await entorno({ sshd: null, ss: 'LISTEN 0 128 [::]:2201 [::]:* users:(("sshd",pid=1,fd=4))' });
  assert.equal(correr(v6, ['--interfaz-externa', 'eth0']).status, 2);
  // sin ninguna fuente: aviso
  const nada = await entorno({ sshd: null, ss: null });
  const a = correr(nada, ['--interfaz-externa', 'eth0']);
  assert.equal(a.status, 0);
  assert.match(a.stderr, /no pude leer los puertos de sshd/);
});

test('M-3: el rollback respalda y restaura también DOCKER-USER de IPv6', async () => {
  const e = await entorno({ sleepFalso: true });
  correr(e, ['--aplicar', '--interfaz-externa', 'eth0', '--rollback-segundos', '30']);
  await espera(2500);
  const l = await llamadas(e);
  assert.ok(l.includes('ip6tables-restore --noflush'));
  assert.equal(l.filter((x) => x === 'ip6tables-restore --noflush').length, 2, 'aplicación + rollback v6');
  assert.ok((await readdir(e.respaldo)).some((f) => f.startsWith('ip6tables-') && f.endsWith('.rules')), 'respaldo de ip6tables');
  assert.ok(l.some((x) => x.startsWith('ip6tables-save')));
});

test('M-3: un --chequeo con tope: si cuelga más que CHEQUEO_TIMEOUT se trata como fallo y revierte', async () => {
  const e = await entorno();
  const antes = Date.now();
  const r = spawnSync('bash', [script, '--aplicar', '--interfaz-externa', 'eth0', '--ip-db-deploy', IP_DB, '--chequeo', 'sleep 30'], {
    encoding: 'utf8', env: { PATH: `${e.bin}:${process.env.PATH}`, ARCHIVO_CONFIRMACION: e.confirmacion, DIR_RESPALDO: e.respaldo, UFW_DIR: e.ufwDir, UFW_DEFAULT: e.defecto, HOME: e.dir, CHEQUEO_TIMEOUT: '1' },
  });
  assert.equal(r.status, 1);
  assert.ok(Date.now() - antes < 8000, 'el chequeo no espera los 30 s');
  assert.match(r.stderr, /superó 1s/);
  assert.equal(await readFile(path.join(e.ufwDir, 'user.rules'), 'utf8'), 'ORIGINAL\n');
  assert.equal(correr(e, ['--interfaz-externa', 'eth0', '--aplicar']).status !== undefined, true);
  const mal = spawnSync('bash', [script, '--interfaz-externa', 'eth0', '--ip-db-deploy', IP_DB], { encoding: 'utf8', env: { PATH: `${e.bin}:${process.env.PATH}`, UFW_DIR: e.ufwDir, UFW_DEFAULT: e.defecto, CHEQUEO_TIMEOUT: '1;ls', HOME: e.dir } });
  assert.equal(mal.status, 2);
});

test('M-3: tras un rollback inmediato el temporizador viejo queda cancelado y no revierte de nuevo', async () => {
  const e = await entorno({ sleepFalso: true });
  const r = correr(e, ['--aplicar', '--interfaz-externa', 'eth0', '--chequeo', 'exit 1', '--rollback-segundos', '30']);
  assert.equal(r.status, 1);
  await espera(2500);
  const l = await llamadas(e);
  // aplicación (1) + rollback inmediato (1): el temporizador, al despertar, ve el archivo .cancelado y no restaura una tercera vez.
  assert.equal(l.filter((x) => x === 'iptables-restore --noflush').length, 2, `restores: ${l.filter((x) => x.includes('restore')).join(' | ')}`);
  assert.ok((await readdir(e.respaldo)).some((f) => f.endsWith('.cancelado')));
});

test('B-5: el encabezado de uso lista los puertos por defecto reales y advierte del eval de --chequeo', async () => {
  const texto = await readFile(script, 'utf8');
  const porDefecto = texto.match(/^puertos_docker="([^"]+)"/m)[1];
  const uso = texto.match(/\[--puertos-host-desde-docker ([^\]]+)\]/)[1];
  assert.equal(uso, porDefecto);
  assert.match(texto, /es un `eval` escrito por el OPERADOR/);
  assert.match(texto, /ip -o -6 route show default/);
  assert.match(texto, /NO retira reglas `ufw allow\/deny` viejas/);
});

test('B-1 (ronda 4): una IP con ceros a la izquierda se RECHAZA (iptables podría leerla como octal)', async () => {
  const e = await entorno();
  for (const mala of ['010.1.1.1', '0177.0.0.1', '1.2.3.04', '100.064.0.1', '1.02.3.4', '00.1.1.1']) {
    const r = correr(e, ['--interfaz-externa', 'eth0', '--ip-db-deploy', mala], { sinIp: true });
    assert.equal(r.status, 2, `«${mala}»`);
    assert.match(r.stderr, /ceros a la izquierda/);
  }
  assert.equal(correr(e, ['--interfaz-externa', 'eth0', '--ip-db-deploy', '100.64.0.10'], { sinIp: true }).status, 0);
  assert.deepEqual(await llamadas(e), []);
});

test('B-2 (ronda 4): --ip-db-deploy no puede ser metadatos (169.254/16) ni caer en una red de jobs', async () => {
  const e = await entorno();
  for (const mala of ['169.254.169.254', '169.254.0.1', '172.29.250.5', '172.29.251.77']) {
    const r = correr(e, ['--interfaz-externa', 'eth0', '--ip-db-deploy', mala], { sinIp: true });
    assert.equal(r.status, 2, mala);
    assert.match(r.stderr, /metadatos o una red de jobs/);
  }
  // Con subredes de jobs propias: la regla sigue a las subredes configuradas.
  const propia = correr(e, ['--interfaz-externa', 'eth0', '--subred-jobs-pr', '10.99.0.0/16', '--ip-db-deploy', '10.99.4.4'], { sinIp: true });
  assert.equal(propia.status, 2);
  assert.equal(correr(e, ['--interfaz-externa', 'eth0', '--ip-db-deploy', '172.29.249.5'], { sinIp: true }).status, 0);
  assert.deepEqual(await llamadas(e), []);
});

test('B-2 (ronda 4): con --aplicar la IP tiene que ser LOCAL del host; si no, error 2 sin tocar nada', async () => {
  const e = await entorno({ ipLocal: '100.64.0.1' });
  const r = correr(e, ['--aplicar', '--interfaz-externa', 'eth0', '--ip-db-deploy', '203.0.113.7']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /no es una IP local/);
  const cambios = (await llamadas(e)).filter((l) => /^(ufw|iptables-restore|iptables-save)/.test(l));
  assert.deepEqual(cambios, []);
  // El plan (sin --aplicar) no consulta las IPs locales: se puede revisar desde otra máquina.
  assert.equal(correr(e, ['--interfaz-externa', 'eth0', '--ip-db-deploy', '203.0.113.7']).status, 0);
});

test('B-3 (ronda 4): re-ejecutar con puertos nuevos es idempotente: borra las reglas de jobs y el orden sigue correcto', async () => {
  const e = await entorno();
  const args = ['--aplicar', '--interfaz-externa', 'eth0', '--rollback-segundos', '30'];
  assert.equal(correr(e, [...args, '--puertos-host-deploy', '22']).status, 0);
  // Segunda ejecución con un puerto más: sin el borrado previo el allow nuevo quedaría POR ENCIMA del deny de PR y la verificación revertiría.
  const r = correr(e, [...args, '--puertos-host-deploy', '22,2222']);
  assert.equal(r.status, 0, r.stderr);
  const lineas = await llamadas(e);
  assert.ok(lineas.some((l) => l === 'ufw --force delete deny in on br-jobs-pr'));
  assert.ok(lineas.some((l) => l === 'ufw --force delete allow in on br-jobs-deploy to any port 2222 proto tcp'));
  const reglas = JSON.parse(await readFile(e.estado, 'utf8')).map((x) => x.join(' '));
  assert.equal(reglas[0], 'deny in on br-jobs-pr');
  assert.equal(reglas.filter((x) => x === 'deny in on br-jobs-pr').length, 1, 'sin duplicados');
  assert.equal(reglas.filter((x) => x === 'deny in on br-jobs-deploy').length, 1);
  assert.ok(reglas.indexOf('allow in on br-jobs-deploy to any port 2222 proto tcp') < reglas.indexOf('deny in on br-jobs-deploy'));
});

test('B-4 (ronda 4): la verificación de orden declara que solo mira IPv4; el comentario ya no dice `ufw insert`', async () => {
  const texto = await readFile(script, 'utf8');
  assert.match(texto, /LÍMITE DECLARADO: solo mira las reglas IPv4/);
  assert.match(texto, /va PRIMERO \(ufw prepend\)/);
  assert.ok(!/\(ufw insert\)/.test(texto));
});

const indiceDe = (lineas, f) => lineas.findIndex(f);
const ultimoDe = (lineas, f) => { for (let i = lineas.length - 1; i >= 0; i--) if (f(lineas[i])) return i; return -1; };

test('C+S MEDIO (ronda 5): INPUT queda protegido por los puentes de jobs ANTES de borrar reglas de ufw y hasta verificar el orden', async () => {
  const e = await entorno();
  const args = ['--aplicar', '--interfaz-externa', 'eth0', '--rollback-segundos', '30', '--puertos-host-deploy', '22'];
  assert.equal(correr(e, args).status, 0);
  assert.equal(correr(e, args).status, 0); // la 2.ª ya borra reglas existentes
  const l = await llamadas(e);
  const drops = l.map((x, i) => [x, i]).filter(([x]) => x === 'iptables -I INPUT 1 -i br-jobs-pr -j DROP' || x === 'iptables -I INPUT 1 -i br-jobs-deploy -j DROP');
  assert.equal(drops.length, 4, 'dos puentes por ejecución');
  const primerDelete = indiceDe(l, (x) => x.startsWith('ufw --force delete'));
  assert.ok(primerDelete > drops[0][1] && drops[0][1] < primerDelete && drops[1][1] < primerDelete, 'el DROP va antes del primer delete');
  // Se quita DESPUÉS del último prepend y de la última verificación `ufw status numbered`.
  const quitaPr = ultimoDe(l, (x) => x === 'iptables -D INPUT -i br-jobs-pr -j DROP');
  assert.ok(quitaPr > ultimoDe(l, (x) => x.startsWith('ufw prepend')));
  assert.ok(quitaPr > ultimoDe(l, (x) => x === 'ufw status numbered'));
  assert.ok(ultimoDe(l, (x) => x === 'iptables -D INPUT -i br-jobs-deploy -j DROP') > 0);
});

test('C+S BAJO-5 (ronda 5): duplicados previos de reglas de jobs se borran todos y queda una sola copia en orden', async () => {
  const e = await entorno();
  await writeFile(e.estado, JSON.stringify([
    ['deny', 'in', 'on', 'br-jobs-pr'], ['deny', 'in', 'on', 'br-jobs-pr'],
    ['allow', 'in', 'on', 'br-jobs-deploy', 'to', 'any', 'port', '22', 'proto', 'tcp'], ['allow', 'in', 'on', 'br-jobs-deploy', 'to', 'any', 'port', '22', 'proto', 'tcp'],
    ['deny', 'in', 'on', 'br-jobs-deploy'], ['deny', 'in', 'on', 'br-jobs-deploy'], ['allow', '22/tcp'],
  ]));
  const r = correr(e, ['--aplicar', '--interfaz-externa', 'eth0', '--rollback-segundos', '30', '--puertos-host-deploy', '22']);
  assert.equal(r.status, 0, r.stderr);
  const reglas = JSON.parse(await readFile(e.estado, 'utf8')).map((x) => x.join(' '));
  for (const regla of ['deny in on br-jobs-pr', 'deny in on br-jobs-deploy', 'allow in on br-jobs-deploy to any port 22 proto tcp']) assert.equal(reglas.filter((x) => x === regla).length, 1, regla);
  assert.equal(reglas[0], 'deny in on br-jobs-pr');
});

test('QA BAJO-1 (ronda 5): al quitar un puerto de --puertos-host-deploy se borra el allow sobrante y la reaplicación NO aborta', async () => {
  const e = await entorno();
  const args = ['--aplicar', '--interfaz-externa', 'eth0', '--rollback-segundos', '30'];
  assert.equal(correr(e, [...args, '--puertos-host-deploy', '22,2222']).status, 0);
  const r = correr(e, [...args, '--puertos-host-deploy', '22']);
  assert.equal(r.status, 0, r.stderr);
  const reglas = JSON.parse(await readFile(e.estado, 'utf8')).map((x) => x.join(' '));
  assert.ok(!reglas.some((x) => x.includes('port 2222')), 'el allow viejo se retiró');
  assert.ok(reglas.some((x) => x === 'allow in on br-jobs-deploy to any port 22 proto tcp'));
});

test('C+S BAJO-2 / QA BAJO-2 (ronda 5): si falla un prepend, revierte al instante y quita el DROP, también con --sin-rollback', async () => {
  for (const extra of [[], ['--sin-rollback']]) {
    const e = await entorno({ prependFalla: true });
    const r = correr(e, ['--aplicar', '--interfaz-externa', 'eth0', ...(extra.length ? extra : ['--rollback-segundos', '30'])]);
    assert.equal(r.status, 1, r.stderr);
    assert.match(r.stderr, /FALLÓ la aplicación de las reglas de ufw/);
    const l = await llamadas(e);
    assert.ok(l.includes('iptables -D INPUT -i br-jobs-pr -j DROP'), 'el DROP temporal se quita en el rollback');
    assert.ok(l.some((x) => x === 'ufw --force disable'), 'ufw vuelve al estado previo');
  }
});

test('C+S BAJO-2 (ronda 5): si el orden queda mal, el rollback también quita el DROP temporal de INPUT', async () => {
  const e = await entorno({ ordenMalo: true });
  const r = correr(e, ['--aplicar', '--interfaz-externa', 'eth0', '--rollback-segundos', '30', '--puertos-host-deploy', '22']);
  assert.equal(r.status, 1);
  assert.ok((await llamadas(e)).includes('iptables -D INPUT -i br-jobs-deploy -j DROP'));
});

test('C+S BAJO-3 (ronda 5): subredes y bits con ceros a la izquierda u octetos fuera de rango se rechazan', async () => {
  const e = await entorno();
  for (const [opcion, valor] of [['--subred-jobs-pr', '172.29.250.0/024'], ['--subred-jobs-pr', '172.029.250.0/24'], ['--subred-jobs-deploy', '172.29.300.0/24'], ['--subred-jobs-deploy', '172.29.251.0/33'], ['--subredes-docker', '172.16.0.0/08']]) {
    const r = correr(e, ['--interfaz-externa', 'eth0', opcion, valor]);
    assert.equal(r.status, 2, `${opcion} ${valor}`);
  }
  assert.equal(correr(e, ['--interfaz-externa', 'eth0']).status, 0);
});

test('C+S BAJO-4 (ronda 5): el código declara que el chequeo de IP local acepta cualquier IP local; sin `ip | grep` bajo pipefail', async () => {
  const texto = await readFile(script, 'utf8');
  assert.match(texto, /también acepta secundarias o la de un puente de Docker/);
  assert.ok(!/ip -4 -o addr show to "\$ip_db_deploy" 2>\/dev\/null \| grep/.test(texto));
  assert.ok(!/milisegundos/.test(texto));
});

const dropsActuales = async (e) => (await readFile(e.drops, 'utf8')).split('\n').filter(Boolean);

test('QA M-1 (ronda 6): DROP colgados de una ejecución muerta (kill -9) con duplicados: la reaplicación los borra TODOS y termina sin ninguno', async () => {
  const e = await entorno();
  await writeFile(e.drops, 'br-jobs-deploy\nbr-jobs-pr\nbr-jobs-deploy\nbr-jobs-pr\nbr-jobs-deploy\n');
  const r = correr(e, ['--aplicar', '--interfaz-externa', 'eth0', '--sin-rollback', '--puertos-host-deploy', '22']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(await dropsActuales(e), []);
});

test('QA M-1 (ronda 6): el script muerto por SIGTERM a mitad de ufw revierte y deja 0 DROP; la reaplicación posterior también termina con 0', async () => {
  const e = await entorno();
  // ufw falso lento en `prepend` para poder matar al script a mitad.
  const ufw = await readFile(path.join(e.bin, 'ufw'), 'utf8');
  await writeFile(path.join(e.bin, 'ufw'), ufw.replace("const cmd = a[0];", "const cmd = a[0]; if (cmd === 'prepend') Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1500);"));
  const hijo = spawn('bash', [script, '--aplicar', '--interfaz-externa', 'eth0', '--sin-rollback', '--ip-db-deploy', IP_DB, '--puertos-host-deploy', '22'], { env: { PATH: `${e.bin}:${process.env.PATH}`, ARCHIVO_CONFIRMACION: e.confirmacion, DIR_RESPALDO: e.respaldo, UFW_DIR: e.ufwDir, UFW_DEFAULT: e.defecto, HOME: e.dir }, stdio: 'ignore' });
  await espera(800);
  assert.equal((await dropsActuales(e)).length, 2, 'durante la aplicación hay un DROP por puente');
  hijo.kill('SIGTERM');
  await new Promise((resolve) => hijo.on('exit', resolve));
  await espera(2500);
  assert.deepEqual(await dropsActuales(e), [], 'el trap quitó los DROP');
  assert.ok((await llamadas(e)).some((x) => x === 'ufw --force disable'), 'y revirtió ufw');
  await writeFile(path.join(e.bin, 'ufw'), ufw);
  assert.equal(correr(e, ['--aplicar', '--interfaz-externa', 'eth0', '--sin-rollback', '--puertos-host-deploy', '22']).status, 0);
  assert.deepEqual(await dropsActuales(e), []);
});

test('C+S BAJO-2 (ronda 6): si falla el SEGUNDO -I de INPUT se revierte, sale 1 y no queda ningún DROP', async () => {
  const e = await entorno();
  const r = correr(e, ['--aplicar', '--interfaz-externa', 'eth0', '--sin-rollback'], { env: { IPT_FALLA_SEGUNDO_I: '1' } });
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stderr, /FALLÓ el DROP temporal/);
  assert.deepEqual(await dropsActuales(e), []);
  assert.ok(!(await llamadas(e)).some((x) => x.startsWith('ufw --force delete')), 'ufw no se tocó');
});

test('C+S BAJO-3 (ronda 6 + lote 115): LC_ALL=C solo en las llamadas a ufw; no se exporta, así que no llega a --chequeo ni al temporizador', async () => {
  const texto = await readFile(script, 'utf8');
  assert.match(texto, /^ufw_c\(\) \{ LC_ALL=C "\$UFW" "\$@"; \}$/m);
  assert.ok(!/^export LC_ALL/m.test(texto), 'sin export global');
  assert.ok(!/"\$UFW" (status|--force|default|prepend|allow|deny)/.test(texto), 'toda llamada a ufw pasa por ufw_c');
  const e = await entorno();
  const marcaChequeo = path.join(e.dir, 'lc-del-chequeo.txt');
  const r = correr(e, ['--aplicar', '--interfaz-externa', 'eth0', '--sin-rollback', '--chequeo', `printf '%s' "\${LC_ALL-vacio}" > '${marcaChequeo}'`]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(await readFile(marcaChequeo, 'utf8'), 'vacio', 'el --chequeo no hereda LC_ALL');
});

test('lote 115 (#1250 BAJO): con temporizador propio los viejos se cancelan DESPUÉS de armarlo (y el propio no); con --sin-rollback no se retira la red de seguridad previa', async () => {
  const texto = await readFile(script, 'utf8');
  assert.ok(texto.indexOf('setsid nohup') < texto.indexOf('touch "${viejo%.sh}.cancelado"'), 'se cancelan los viejos tras armar el nuevo');
  const e = await entorno({ sleepFalso: true });
  await mkdir(e.respaldo, { recursive: true });
  await writeFile(path.join(e.respaldo, 'rollback-20250101-000000.sh'), '#!/bin/sh\n');
  const sin = correr(e, ['--aplicar', '--interfaz-externa', 'eth0', '--sin-rollback']);
  assert.equal(sin.status, 0, sin.stderr);
  assert.ok(!(await readdir(e.respaldo)).some((f) => f.endsWith('.cancelado')), '--sin-rollback no toca los temporizadores previos');
  const con = correr(e, ['--aplicar', '--interfaz-externa', 'eth0']);
  assert.equal(con.status, 0, con.stderr);
  const archivos = await readdir(e.respaldo);
  const cancelados = archivos.filter((f) => f.endsWith('.cancelado'));
  const scripts = archivos.filter((f) => /^rollback-.*\.sh$/.test(f));
  assert.ok(cancelados.includes('rollback-20250101-000000.cancelado'));
  assert.equal(cancelados.length, scripts.length - 1, 'se cancelan todos los viejos menos el nuevo (que no se cancela a sí mismo)');
});

test('lote 115 (#1250 BAJO): flock: una segunda ejecución concurrente se rechaza (código 2) sin cancelar nada ni tocar el firewall', async () => {
  const e = await entorno({ sleepFalso: true });
  await mkdir(e.respaldo, { recursive: true });
  await writeFile(path.join(e.respaldo, 'rollback-20250101-000000.sh'), '#!/bin/sh\n');
  const dueno = spawn('bash', ['-c', `exec 9> '${path.join(e.respaldo, '.aplicar.lock')}'; flock 9; sleep 4`], { stdio: 'ignore' });
  await espera(500);
  try {
    const r = correr(e, ['--aplicar', '--interfaz-externa', 'eth0']);
    assert.equal(r.status, 2, r.stderr);
    assert.match(r.stderr, /otra ejecución de --aplicar está en curso/);
    assert.ok(!(await readdir(e.respaldo)).some((f) => f.endsWith('.cancelado')));
    assert.deepEqual(await llamadas(e), []);
  } finally { dueno.kill(); }
  await new Promise((resolve) => dueno.on('exit', resolve));
  assert.equal(correr(e, ['--aplicar', '--interfaz-externa', 'eth0', '--sin-rollback']).status, 0, 'liberado el candado, aplica');
});

test('lote 115 (#1250 BAJO): el temporizador de rollback no hereda el candado (no bloquea la siguiente ejecución mientras duerme)', async () => {
  const e = await entorno({ sleepFalso: true, confirmaEnSleep: false });
  const r = correr(e, ['--aplicar', '--interfaz-externa', 'eth0', '--rollback-segundos', '600']);
  assert.equal(r.status, 0, r.stderr);
  const texto = await readFile(script, 'utf8');
  assert.match(texto, /rollback-\$marca\.log" 2>&1 9>&- &/);
});

test('lote 115 (#1250 BAJO): al_salir no quita los DROP antes del rollback (el script de rollback ya los quita al final)', async () => {
  const texto = await readFile(script, 'utf8');
  const funcion = texto.match(/^al_salir\(\) \{.*\}$/m)[0];
  assert.ok(!/quitar_drops_temporales/.test(funcion), funcion);
  assert.match(funcion, /bash "\$script_rollback"/);
});

test('lote 115 (#1250 BAJO): terminado_ok se pone al FINAL: si iptables-restore de DOCKER-USER falla, el trap revierte y quita los DROP', async () => {
  const texto = await readFile(script, 'utf8');
  assert.ok(texto.lastIndexOf('terminado_ok=1') > texto.indexOf('reglas_docker_user 4 | "$IPTABLES_RESTORE"'));
  const e = await entorno();
  const r = correr(e, ['--aplicar', '--interfaz-externa', 'eth0', '--sin-rollback'], { env: { IPT_RESTORE_FALLA: '1' } });
  assert.notEqual(r.status, 0);
  assert.ok((await llamadas(e)).some((x) => x === 'ufw --force disable'), 'el trap corrió el rollback');
  assert.deepEqual(await dropsActuales(e), []);
});

test('lote 115 (#1250 BAJO): la doc explica qué hacer tras kill -9 con --sin-rollback (DROP colgado)', async () => {
  const doc = await readFile(path.resolve(path.dirname(script), '..', '..', 'docs', 'endurecimiento-infra.md'), 'utf8');
  assert.match(doc, /iptables -D INPUT -i <puente> -j DROP/);
  assert.match(doc, /`kill -9`[^\n]*`--sin-rollback`|`--sin-rollback`[^\n]*`kill -9`/);
});
