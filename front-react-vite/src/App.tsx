import { WalletBar } from "./components/WalletBar";
import "./App.css";

function App() {
  return (
    <main style={{ maxWidth: 880, margin: "40px auto", padding: "0 20px" }}>
      <h1>Citax Vault</h1>
      <p>Tesorería Multisig Programable, Cuentas Inteligentes y Nómina en Cardano.</p>
      <hr />
      <WalletBar />
    </main>
  );
}

export default App;
