import { useEffect, useState } from "react";
import "./Dashboard.css";
import { useNavigate } from "react-router-dom";

const REFRESH_MS = 3000;

function Dashboard() {
  const [password, setPassword] = useState(sessionStorage.getItem("dashboardPassword") || "");
  const [typed, setTyped] = useState("");
  const [cursor, setCursor] = useState(null); // null means the newest page
  const [page, setPage] = useState({ transactions: [], nextCursor: null });
  const [error, setError] = useState("");
  const navigate = useNavigate();

  useEffect(() => {
    if (!password) return;
    let active = true; // ignore replies that arrive after the page or password changed

    async function loadTransactions() {
      try {
        const query = cursor ? `?before=${cursor}` : "";
        const res = await fetch(`${process.env.REACT_APP_API_URL}/api/transactions${query}`, {
          headers: { Authorization: `Bearer ${password}` },
        });
        const data = await res.json();
        if (!active) return;
        if (res.status === 401) {
          sessionStorage.removeItem("dashboardPassword");
          setPassword("");
        }
        if (!res.ok) {
          setError(data.error);
          return;
        }
        sessionStorage.setItem("dashboardPassword", password);
        setPage(data);
        setError("");
      } catch {
        if (active) setError("Cannot reach the server");
      }
    }

    loadTransactions();
    const interval = setInterval(loadTransactions, REFRESH_MS);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [password, cursor]);

  function logIn(e) {
    e.preventDefault();
    setError("");
    setPassword(typed);
    setTyped("");
  }

  if (!password) {
    return (
      <div className="dashboard">
        <form className="dashcard" onSubmit={logIn}>
          <h2>Transaction Dashboard</h2>
          {error && <p role="alert">{error}</p>}
          <input
            type="password"
            aria-label="Dashboard password"
            placeholder="Dashboard password"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
          />
          <button type="submit">Open dashboard</button>
        </form>
        <button onClick={() => navigate("/")}>Back to QR Generator</button>
      </div>
    );
  }

  return (
    <div className="dashboard">
     <div className="dashcard">
      <h2>Transaction Dashboard</h2>
      {error && <p role="alert">{error}</p>}

      <table>
        <thead>
  <tr>
    <th>ID</th>
    <th>Transaction ID</th>
    <th>Amount</th>
    <th>Note</th>
    <th>Status</th>
    <th>Created At</th>
  </tr>
</thead>


        <tbody>
  {page.transactions.map((tx) => (
    <tr key={tx.id}>
      <td>{tx.id}</td>
      <td>{tx.payment_link_id}</td>
      <td>{tx.amount}</td>
      <td>{tx.note}</td>
      <td className={`status-${tx.status.toLowerCase()}`}>{tx.status}</td>
      <td>{tx.created_at}</td>
    </tr>
  ))}
</tbody>

      </table>
      </div>
      {cursor && <button onClick={() => setCursor(null)}>Newest</button>}
      {page.nextCursor && <button onClick={() => setCursor(page.nextCursor)}>Older</button>}
      <button onClick={() => navigate("/")}>

  Back to QR Generator
</button>
    </div>
  );
  

}


export default Dashboard;
