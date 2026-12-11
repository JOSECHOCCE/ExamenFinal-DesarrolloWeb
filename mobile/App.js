import React, { useEffect, useRef, useState } from 'react';
import { Alert, AppState, Button, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { StatusBar } from 'expo-status-bar';
import { incrementarConteo, validarMovimiento } from '../packages/shared/index.js';
import { createOutbox } from './outbox.js';

const outbox = createOutbox(AsyncStorage);
const newId = () => `mobile-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
const initialUrl = process.env.EXPO_PUBLIC_API_URL || 'http://192.168.1.10:3000/api';

export default function App() {
  const [url, setUrl] = useState(initialUrl);
  const [token, setToken] = useState('lab-operator-local');
  const [products, setProducts] = useState([]);
  const [selected, setSelected] = useState(null);
  const [quantity, setQuantity] = useState('1');
  const [lot, setLot] = useState('');
  const [reason, setReason] = useState('Movimiento de almacén');
  const [outgoing, setOutgoing] = useState(false);
  const [queue, setQueue] = useState([]);
  const [counts, setCounts] = useState([]);
  const [scanner, setScanner] = useState(false);
  const [permission, requestPermission] = useCameraPermissions();
  const [message, setMessage] = useState('Catálogo pendiente de sincronización');
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const scanLock = useRef(false);
  const countWrite = useRef(false);
  const ready = useRef(false);

  async function request(path, body) {
    if (!/^https?:\/\//.test(url)) throw new Error('Ingrese una URL HTTP o HTTPS válida');
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    try {
      const response = await fetch(`${url.replace(/\/$/, '')}${path}`, {
        method: body ? 'POST' : 'GET',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: controller.signal
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || `HTTP ${response.status}`);
      return data;
    } finally { clearTimeout(timeout); }
  }

  async function synchronize() {
    if (running.current || !ready.current) return;
    running.current = true;
    setBusy(true);
    try {
      await outbox.sync(async job => {
        const { endpoint, queuedAt, ...body } = job;
        await request(endpoint, body);
      });
      const catalogue = await request('/products');
      await AsyncStorage.setItem('farmastock-catalogue', JSON.stringify(catalogue));
      setProducts(catalogue);
      setMessage('Sincronización completa. Existencias verificadas en servidor.');
    } catch (error) {
      setMessage(`Pendiente: ${error.message}. La cola conserva el orden; revise el primer movimiento si hay conflicto.`);
    } finally {
      setQueue(await outbox.list());
      running.current = false;
      setBusy(false);
    }
  }

  useEffect(() => {
    let active = true;
    Promise.all([
      AsyncStorage.getItem('farmastock-catalogue'),
      AsyncStorage.getItem('farmastock-counts'), outbox.list()
    ]).then(([catalogue, draft, pending]) => {
      if (!active) return;
      setProducts(JSON.parse(catalogue || '[]'));
      setCounts(JSON.parse(draft || '[]'));
      setQueue(pending);
      ready.current = true;
    }).catch(error => setMessage(`No se pudo recuperar la copia local: ${error.message}`));
    return () => { active = false; ready.current = false; };
  }, []);

  useEffect(() => {
    // Retry while foregrounded and after connectivity returns; failed heads stay FIFO.
    const interval = setInterval(() => { if (AppState.currentState === 'active') synchronize(); }, 15000);
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') synchronize(); });
    return () => { clearInterval(interval); subscription.remove(); };
  }, [url, token]);

  async function enqueueMovement() {
    if (!selected || busy || !ready.current) return;
    const body = {
      productId: selected.id, tipo: outgoing ? 'salida' : 'entrada',
      cantidad: Number(quantity), lote: lot.trim(), motivo: reason.trim(), operationId: newId()
    };
    const errors = validarMovimiento(body);
    if (Object.keys(errors).length) { Alert.alert('Revise los datos', Object.values(errors).join('\n')); return; }
    setBusy(true);
    try {
      await outbox.enqueue({ endpoint: '/movements', ...body });
      setQueue(await outbox.list());
      setMessage('Movimiento guardado en la cola local; pendiente de aprobación del servidor.');
      setSelected(null);
    } catch (error) { Alert.alert('No se guardó el movimiento', error.message); }
    finally { setBusy(false); }
    synchronize();
  }

  async function scan(code) {
    if (scanLock.current || countWrite.current) return;
    scanLock.current = true;
    countWrite.current = true;
    setScanner(false);
    try {
      if (!products.some(product => product.codigoBarras === code)) throw new Error('Código no encontrado en el catálogo local. Actualice el catálogo.');
      const next = incrementarConteo(counts, code);
      await AsyncStorage.setItem('farmastock-counts', JSON.stringify(next));
      setCounts(next);
      setMessage('Código registrado: se incrementó una unidad en el conteo.');
    } catch (error) { Alert.alert('Escaneo', error.message); }
    finally { countWrite.current = false; }
  }

  async function sendCount() {
    if (!counts.length || busy || countWrite.current) return;
    countWrite.current = true;
    scanLock.current = true;
    setScanner(false);
    setBusy(true);
    try {
      await outbox.enqueue({ endpoint: '/counts', items: counts, operationId: newId() });
      await AsyncStorage.setItem('farmastock-counts', '[]');
      setCounts([]);
      setQueue(await outbox.list());
    } catch (error) { Alert.alert('Conteo pendiente', error.message); }
    finally { countWrite.current = false; setBusy(false); }
    synchronize();
  }

  return <View style={styles.screen}>
    <StatusBar style="dark" />
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Text style={styles.eyebrow}>FARMASTOCK / ALMACÉN</Text>
      <Text style={styles.title}>Inventario en tus manos</Text>
      <Text>Operador móvil · los cambios de precio y las bajas requieren un administrador.</Text>
      <View style={styles.card}>
        <Text style={styles.heading}>Conexión de laboratorio</Text>
        <Text>URL de la API (IP de tu PC en la misma red)</Text>
        <TextInput accessibilityLabel="URL de la API" autoCapitalize="none" style={styles.input} value={url} onChangeText={setUrl} />
        <Text>Token de operador</Text>
        <TextInput accessibilityLabel="Token de operador" secureTextEntry autoCapitalize="none" style={styles.input} value={token} onChangeText={setToken} />
        <Text style={styles.small}>Acceso de demostración local. No uses credenciales reales ni publiques esta API sin autenticación de producción.</Text>
        <Button title={busy ? 'Procesando…' : 'Actualizar y sincronizar'} disabled={busy} onPress={synchronize} />
        <Text accessibilityLiveRegion="polite" style={styles.notice}>{message}</Text>
      </View>
      <Text style={styles.heading}>Catálogo local · {products.length} productos</Text>
      {products.filter(p => p.activo).map(product => <View key={product.id} style={styles.card}>
        <Text style={styles.heading}>{product.nombre}</Text>
        <Text>{product.sku} · {product.categoria}</Text>
        <Text style={product.stockActual <= product.stockMinimo ? styles.critical : styles.normal}>
          {product.stockActual} unidades · mínimo {product.stockMinimo}
        </Text>
        <Text style={styles.small}>Última copia sincronizada; el servidor verifica cada salida.</Text>
        <Button title="Registrar movimiento" onPress={() => { setSelected(product); setLot(''); setQuantity('1'); }} />
      </View>)}
      {selected && <View style={styles.card}>
        <Text style={styles.heading}>{selected.nombre}</Text>
        <View style={styles.row}><Text>Salida de almacén</Text><Switch accessibilityLabel="Salida de almacén" value={outgoing} onValueChange={setOutgoing} /></View>
        <Text>Cantidad</Text><TextInput accessibilityLabel="Cantidad" style={styles.input} keyboardType="number-pad" value={quantity} onChangeText={setQuantity} />
        <Text>Lote</Text><TextInput accessibilityLabel="Lote" style={styles.input} value={lot} onChangeText={setLot} />
        <Text>Motivo</Text><TextInput accessibilityLabel="Motivo" style={styles.input} value={reason} onChangeText={setReason} />
        <Button title="Guardar en cola y sincronizar" disabled={busy} onPress={enqueueMovement} />
        <Button title="Cancelar" onPress={() => setSelected(null)} />
      </View>}
      <View style={styles.card}>
        <Text style={styles.heading}>Conteo físico por código</Text>
        <Button title="Escanear una unidad" disabled={busy} onPress={async () => {
          if (countWrite.current) return;
          if (!permission?.granted && !(await requestPermission()).granted) return;
          scanLock.current = false; setScanner(true);
        }} />
        {scanner && <>
          <CameraView style={styles.camera} onBarcodeScanned={({ data }) => scan(data)} barcodeScannerSettings={{ barcodeTypes: ['ean13', 'ean8', 'code128', 'qr'] }} />
          <Button title="Cerrar cámara" onPress={() => setScanner(false)} />
        </>}
        {counts.map(item => <Text key={item.codigo}>{item.codigo}: {item.cantidad} unidades</Text>)}
        <Button title="Enviar conteo para revisión" disabled={busy || !counts.length} onPress={sendCount} />
        <Text style={styles.small}>El conteo no modifica existencias. El supervisor aprueba el ajuste mediante un movimiento.</Text>
      </View>
      <View style={styles.card}>
        <Text style={styles.heading}>Cola FIFO · {queue.length} pendientes</Text>
        {queue.map((job, index) => <Text key={job.operationId}>{index + 1}. {job.tipo || 'conteo'} · {job.queuedAt}</Text>)}
        {!!queue.length && <Button title="Revisar y descartar el primer pendiente" disabled={busy} onPress={() => Alert.alert(
          'Revisar inventario físico', 'Descartar elimina únicamente el pendiente local. Si el servidor ya lo confirmó, su movimiento permanece en Kardex.',
          [{ text: 'Conservar', style: 'cancel' }, { text: 'Descartar', style: 'destructive', onPress: async () => {
            try { await outbox.discard(queue[0].operationId); setQueue(await outbox.list()); }
            catch (error) { Alert.alert('Cola', error.message); }
          } }]
        )} />}
      </View>
    </ScrollView>
  </View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#eff5f5' },
  content: { padding: 20, paddingTop: 58, gap: 18, paddingBottom: 50 },
  eyebrow: { color: '#146b70', fontWeight: '700', letterSpacing: 2, fontSize: 11 },
  title: { color: '#122f3c', fontSize: 30, fontWeight: '700' },
  heading: { color: '#122f3c', fontSize: 18, fontWeight: '600', marginBottom: 5 },
  card: { backgroundColor: 'white', borderRadius: 16, padding: 18, gap: 9, borderWidth: 1, borderColor: '#d8e5e5' },
  input: { borderWidth: 1, borderColor: '#adc5c7', padding: 12, borderRadius: 8, backgroundColor: '#fafdfd' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  notice: { color: '#244f60', lineHeight: 21 }, small: { color: '#506970', fontSize: 12, lineHeight: 18 },
  critical: { color: '#ae2937', fontWeight: '700' }, normal: { color: '#17694c', fontWeight: '700' },
  camera: { height: 260, borderRadius: 12 }
});

