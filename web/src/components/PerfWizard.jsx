import { useState } from 'preact/hooks';

// Performance-test wizard, phase 1: step skeleton only. It shows the
// procedure, criteria and safety limits from the KD360S checklist but
// never triggers pump/heater — execution lands after real-machine
// acceptance, one manually confirmed step at a time.
const GROUPS = [
  {
    id: 'P1', title: 'P1 温度（手动调 PID，autotune 不可用）',
    steps: [
      ['P1a brew 温升', '设目标 88–96°C，盯冷机→目标', '爬升 60–120s 通过，>180s 警告；稳态 ±0.5°C', '硬上限 100°C'],
      ['P1b 蒸汽加热', '打奶模式盯蒸汽温度到 190', '不超 213，超 210 警告', '先人工确认蒸汽锅已充水；单次 ≤120s'],
      ['P1c 温度 PID 手动调', '10–20% 步进改参，等 3–5 分钟', '稳态 ±0.5、无振荡、超调 <1°C', '每次改参观察 ≥3 分钟'],
    ],
  },
  {
    id: 'P2', title: 'P2 压力',
    steps: [
      ['P2a OPV/最大压力', '泵 100% 对闭三通阀到平台→开阀放压', '峰值 ≥10 且残留 ≤1 通过；>12.5 调 OPV', '可一键中止'],
      ['P2b 压力建立 t90', '压力 ramp 0→9 bar', 't90 <5s 通过，5–8 警告，>8 失败', '超时中止'],
      ['P2c 稳态精度', '空手柄定压 9 bar 保持 30s', '稳态 ±0.2 通过，>0.3 失败；按过冲/误差调 pressHighKi 档位', '>12.5 停'],
      ['P2d 预浸填装流量', '空手柄预浸，流量目标 3.0–3.5 ml/s', '偏离基线 >20% 查泵/漏', '水箱空停泵'],
    ],
  },
  {
    id: 'P3', title: 'P3 流量（估算值，靠蓝牙秤校核）',
    steps: [
      ['P3a 流量阶跃', '空手柄 1.5→3.0→5.0→8.0 ml/s，每段 7s', '稳态误差 ±0.3 ml/s，超调 <20%', '开放水路接杯防溢出 + 超时'],
      ['P3b Qmax / Q@9bar', '泵流量校准 + 秤', 'Qmax <5 ml/s 警告泵退化', '水箱空停泵'],
      ['P3c actualFlow 校核', '估算流量 vs 秤实际流量', '误差 >15% 必须做 flow-ff 校准，>30% 失败', '—'],
    ],
  },
  {
    id: 'P4', title: 'P4 秤',
    steps: [
      ['P4a 精度/线性', '已知砝码多点', '误差 <±0.5g 通过', '—'],
      ['P4b 延迟 τ', '滴水→读数稳定时间', '记录并写秤延迟设置', '—'],
      ['P4c 流量校核', '同 P3c', '同 P3c', '—'],
    ],
  },
  {
    id: 'P5', title: 'P5 flow-ff 标定',
    steps: [
      ['P5a 前馈多项式', '诊断页 (Q,P) 回归拟合 a0–a3 后写回', '拟合后估算误差 <10%', '—'],
    ],
  },
];

export function PerfWizard() {
  const [open, setOpen] = useState(null);
  return (
    <div className='card bg-base-100 p-5 shadow-sm'>
      <h2 className='text-base font-semibold'>性能测试向导（一期骨架）</h2>
      <p className='text-base-content/70 mt-0.5 text-sm'>
        P1–P5 分步说明与判据。执行会跑泵/加热，待真机验收后逐项手动确认开启；本期不触发任何执行器。
      </p>
      <div className='mt-3 flex flex-col gap-2'>
        {GROUPS.map(group => (
          <div key={group.id} className='bg-base-200/60 rounded-xl px-3 py-2'>
            <button
              type='button'
              className='flex min-h-11 w-full items-center justify-between gap-2 text-left text-sm font-medium'
              onClick={() => setOpen(open === group.id ? null : group.id)}
              aria-expanded={open === group.id}
            >
              <span>{group.title}</span>
              <span className='badge badge-outline shrink-0'>待真机</span>
            </button>
            {open === group.id && (
              <ul className='flex flex-col gap-2 pb-2'>
                {group.steps.map(([name, how, criteria, safety]) => (
                  <li key={name} className='bg-base-100 rounded-lg px-3 py-2 text-sm'>
                    <div className='font-medium'>{name}</div>
                    <div className='text-base-content/70'>做法：{how}</div>
                    <div className='text-base-content/70'>判据：{criteria}</div>
                    <div className='text-base-content/70'>安全：{safety}</div>
                    <button type='button' className='btn btn-sm mt-2 rounded-full' disabled>
                      开始（待真机）
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>
      <p className='text-base-content/70 mt-3 text-sm'>
        统一安全中止：水箱空停泵、brew ≤100°C、蒸汽 ≤213°C、压力 >12.5 停、超时中止；测蒸汽前人工确认已充水。
      </p>
    </div>
  );
}
