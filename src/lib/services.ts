export type Service = {
  id: string
  name: string
  short: string
  description: string
  image: string
}

export const SERVICES: Service[] = [
  {
    id: 'electrical-installation',
    name: 'Electrical Installation',
    short: 'Complete wiring and fitting for new builds and renovations.',
    description:
      'Full electrical installations for homes and businesses — distribution boards, circuits, lighting, plugs and certification. Done right the first time, to code.',
    image: 'https://images.pexels.com/photos/257736/pexels-photo-257736.jpeg?auto=compress&cs=tinysrgb&h=650&w=940',
  },
  {
    id: 'electrical-maintenance',
    name: 'Electrical Maintenance',
    short: 'Scheduled inspections and upkeep to prevent failures.',
    description:
      'Planned maintenance visits, inspections and testing that keep your installation safe, compliant and reliable — catching problems before they become outages.',
    image: 'https://images.pexels.com/photos/8853523/pexels-photo-8853523.jpeg?auto=compress&cs=tinysrgb&h=650&w=940',
  },
  {
    id: 'electrical-fault-diagnosis',
    name: 'Electrical Fault Diagnosis',
    short: 'Fast, accurate fault-finding for any electrical problem.',
    description:
      'Tripping breakers, dead circuits, flickering lights or unexplained faults — we diagnose the real cause with proper test equipment and explain exactly what it takes to fix it.',
    image: 'https://images.pexels.com/photos/14319099/pexels-photo-14319099.jpeg?auto=compress&cs=tinysrgb&h=650&w=940',
  },
  {
    id: 'electrical-repairs',
    name: 'Electrical Repairs',
    short: 'Reliable repairs for faults, damage and wear.',
    description:
      'From damaged outlets and broken fittings to faulty wiring and burnt components — we repair electrical faults safely and restore your installation to full working order.',
    image: 'https://images.pexels.com/photos/27928762/pexels-photo-27928762.jpeg?auto=compress&cs=tinysrgb&h=650&w=940',
  },
  {
    id: 'equipment-repair-refurbishment',
    name: 'Equipment Repair & Refurbishment',
    short: 'Workshop-grade repair and rebuilding of electrical equipment.',
    description:
      'Motors, control panels, industrial equipment and appliances repaired and refurbished to extend their working life — a smart alternative to costly replacement.',
    image: 'https://images.pexels.com/photos/29181490/pexels-photo-29181490.jpeg?auto=compress&cs=tinysrgb&h=650&w=940',
  },
  {
    id: 'solar-power-solutions',
    name: 'Solar Power Solutions',
    short: 'Solar and backup power systems designed around your needs.',
    description:
      'Grid-tied and backup solar systems, inverter installations and battery storage. We design, supply and install solutions that cut your electricity bill and keep you powered through outages.',
    image: 'https://images.pexels.com/photos/29206488/pexels-photo-29206488.jpeg?auto=compress&cs=tinysrgb&h=650&w=940',
  },
  {
    id: 'cctv-installation',
    name: 'CCTV Installation',
    short: 'Modern camera systems you can view from your phone.',
    description:
      'High-definition CCTV systems for homes and businesses — camera placement, installation, recording setup and remote viewing, all configured and explained.',
    image: 'https://images.pexels.com/photos/20783671/pexels-photo-20783671.jpeg?auto=compress&cs=tinysrgb&h=650&w=940',
  },
  {
    id: 'electric-fence-systems',
    name: 'Electric Fence Systems',
    short: 'Perimeter security fencing, installed and certified.',
    description:
      'Electric fence installation, repairs and compliance certificates. Deter intruders before they reach your walls with a properly engineered perimeter system.',
    image: 'https://images.pexels.com/photos/4267786/pexels-photo-4267786.jpeg?auto=compress&cs=tinysrgb&h=650&w=940',
  },
  {
    id: 'fire-alarm-systems',
    name: 'Fire Alarm Systems',
    short: 'Detection and alarm systems that buy you time.',
    description:
      'Smoke and heat detection, alarm panels and notification systems for homes and commercial buildings — designed, installed and tested to protect people and property.',
    image: 'https://images.pexels.com/photos/39183052/pexels-photo-39183052.jpeg?auto=compress&cs=tinysrgb&h=650&w=940',
  },
  {
    id: 'access-control-systems',
    name: 'Access Control Systems',
    short: 'Card, tag and biometric entry for secure access.',
    description:
      'Access control for gates, doors and offices — card readers, keypads, biometric units and electric locks, installed and commissioned end to end.',
    image: 'https://images.pexels.com/photos/13657444/pexels-photo-13657444.jpeg?auto=compress&cs=tinysrgb&h=650&w=940',
  },
]

export const PROPERTY_TYPES = ['House', 'Apartment / Complex', 'Business / Office', 'Industrial / Warehouse', 'Other']

export const STATUS_STAGES = [
  { key: 'received', label: 'Request Received' },
  { key: 'review', label: 'Under Review' },
  { key: 'assigned', label: 'Electrician Assigned' },
  { key: 'on_the_way', label: 'On The Way' },
  { key: 'in_progress', label: 'Work In Progress' },
  { key: 'completed', label: 'Completed' },
] as const

export type StatusKey = (typeof STATUS_STAGES)[number]['key'] | 'cancelled' | 'rejected' | 'new' | 'accepted' | 'converted'
