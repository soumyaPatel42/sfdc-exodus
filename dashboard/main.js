import { Chart, registerables } from 'chart.js';
Chart.register(...registerables);

// Mock data generator for initial load visualization
const generateMockLogs = () => {
    return [
        { operation: 'Contact Sync', type: 'PERSISTENCE', confidence: 100, match: true, timestamp: new Date().toISOString() },
        { operation: 'Lead Routing', type: 'INTEGRATION', confidence: 95, match: false, timestamp: new Date().toISOString() },
        { operation: 'Email Trigger', type: 'INTEGRATION', confidence: 100, match: true, timestamp: new Date().toISOString() },
        { operation: 'Opportunity Update', type: 'PERSISTENCE', confidence: 80, match: false, timestamp: new Date().toISOString() }
    ];
};

const renderLogs = (logs) => {
    const list = document.getElementById('logs-list');
    list.innerHTML = logs.map(log => `
        <div class="log-item">
            <div class="log-info">
                <div class="log-op">${log.operation}</div>
                <div class="log-type">${log.type}</div>
            </div>
            <div class="log-meta">
                <span class="confidence-text">${log.confidence}%</span>
                <div class="log-status ${log.match ? 'status-match' : 'status-mismatch'}"></div>
            </div>
        </div>
    `).join('');
};

const initChart = (logs) => {
    const ctx = document.getElementById('parityChart').getContext('2d');
    new Chart(ctx, {
        type: 'line',
        data: {
            labels: logs.map((_, i) => `Op ${i + 1}`),
            datasets: [{
                label: 'Confidence Score',
                data: logs.map(l => l.confidence),
                borderColor: '#3b82f6',
                tension: 0.4,
                fill: true,
                backgroundColor: 'rgba(59, 130, 246, 0.1)'
            }]
        },
        options: {
            plugins: { legend: { display: false } },
            scales: {
                y: { min: 0, max: 100, grid: { color: 'rgba(255,255,255,0.05)' }, ticks: { color: '#94a3b8' } },
                x: { grid: { display: false }, ticks: { color: '#94a3b8' } }
            },
            responsive: true,
            maintainAspectRatio: false
        }
    });
};

const updateStats = (logs) => {
    document.getElementById('total-count').innerText = logs.length;
    const avgConfidence = Math.round(logs.reduce((a, b) => a + b.confidence, 0) / logs.length);
    document.getElementById('score-value').innerText = avgConfidence;
    const mismatches = logs.filter(l => !l.match).length;
    document.getElementById('mismatch-count').innerText = mismatches;
    document.getElementById('success-rate').innerText = `${Math.round(((logs.length - mismatches) / logs.length) * 100)}%`;
};

// Application State
const logs = generateMockLogs();
renderLogs(logs);
updateStats(logs);
initChart(logs);
