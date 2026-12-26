import { useEffect, useState, useCallback } from "react";
import { api } from "./api";

export default function Cards({ role, onLogout }) {
  const isAdmin = role === "admin";
  const [cards, setCards] = useState([]);
  const [uid, setUid] = useState("");
  const [ownerName, setOwnerName] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const fail = useCallback(
    (err) => {
      if (err.status === 401) onLogout();
      else setError(err.message);
    },
    [onLogout]
  );

  const load = useCallback(async () => {
    try {
      setCards(await api("/api/cards"));
    } catch (err) {
      fail(err);
    }
  }, [fail]);

  useEffect(() => {
    load();
  }, [load]);

  async function handleAdd(e) {
    e.preventDefault();
    setError("");
    setMessage("");
    try {
      const card = await api("/api/cards", {
        method: "POST",
        body: JSON.stringify({ uid: uid.trim(), ownerName: ownerName.trim() }),
      });
      setMessage(`Registered card ${card.uid} for ${card.ownerName}`);
      setUid("");
      setOwnerName("");
      load();
    } catch (err) {
      fail(err);
    }
  }

  async function toggle(card) {
    setError("");
    setMessage("");
    try {
      await api(`/api/cards/${card._id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: card.status === "active" ? "disabled" : "active" }),
      });
      load();
    } catch (err) {
      fail(err);
    }
  }

  return (
    <div className="card">
      <h3>RFID cards</h3>
      {isAdmin && (
        <form onSubmit={handleAdd}>
          <input placeholder="Card UID (e.g. A1B2C3D4)" value={uid} onChange={(e) => setUid(e.target.value)} />
          <input placeholder="Owner name" value={ownerName} onChange={(e) => setOwnerName(e.target.value)} />
          <button type="submit" disabled={!uid.trim() || !ownerName.trim()}>Register card</button>
        </form>
      )}
      {message && <p><b>{message}</b></p>}
      {error && <p className="error">{error}</p>}

      <div className="table-wrap">
        <table>
          <thead>
            <tr><th>UID</th><th>Owner</th><th>Status</th>{isAdmin && <th>Action</th>}</tr>
          </thead>
          <tbody>
            {cards.map((c) => (
              <tr key={c._id}>
                <td>{c.uid}</td>
                <td>{c.ownerName}</td>
                <td className={c.status === "active" ? "granted" : "denied"}>{c.status}</td>
                {isAdmin && (
                  <td>
                    <button className={c.status === "active" ? "danger" : ""} onClick={() => toggle(c)}>
                      {c.status === "active" ? "Disable" : "Enable"}
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted">
        In the simulation, UIDs are typed by hand. With the real RC522 reader, the UID is read from the card.
      </p>
    </div>
  );
}