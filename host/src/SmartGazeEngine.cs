using System;
using System.Drawing;

namespace AsciiEyeWallpaper
{
    internal enum MonitorGazePhase
    {
        ActiveTracking,
        NeighborGlance,
        AmbientPatrol,
        SoftSynced
    }

    internal struct GazeSample
    {
        public double Nx;
        public double Ny;
        public MonitorGazePhase Phase;
        public bool RequestBlink;
    }

    /// <summary>
    /// Per-monitor organic gaze state machine.
    /// - Active monitor (cursor inside bounds): smooth glide into 1:1 cursor tracking.
    /// - Inactive monitor in SmartAll mode: brief curious glance toward neighbor when cursor leaves
    ///   or moves briskly near the shared border (~180px), then smooth transition into a living
    ///   autonomous idle patrol centered on its own monitor (nx in [0.30..0.70], ny in [0.32..0.68])
    ///   with subtle micro-saccades, occasional relaxed neighbor glances, and staggered blinks.
    /// - Inactive monitor in SyncedAll mode: soft dampened synchronized tracking without bezel pinning.
    /// </summary>
    internal sealed class SmartGazeState
    {
        private readonly int _monitorIndex;
        private readonly Random _rng;
        private readonly double _phaseOffsetA;
        private readonly double _phaseOffsetB;

        private double _currentNx = 0.5;
        private double _currentNy = 0.5;

        private double _patrolTargetNx = 0.5;
        private double _patrolTargetNy = 0.5;
        private double _patrolHoldTimer;
        private bool _patrolDoingNeighborGlance;

        private bool _wasActive;
        private double _timeSinceLeft = 10.0; // Start calm if cursor is already on another screen
        private double _activeBlend;
        private double _borderStationarySeconds;
        private double _clockSeconds;
        private double _nextStaggerBlinkSeconds;

        public MonitorGazePhase CurrentPhase { get; private set; }

        public SmartGazeState(int monitorIndex)
        {
            _monitorIndex = monitorIndex;
            int seed = unchecked(Environment.TickCount ^ ((monitorIndex + 1) * 7919) ^ 0x5A3C19);
            _rng = new Random(seed);
            _phaseOffsetA = (monitorIndex * 1.93) + _rng.NextDouble() * 3.14;
            _phaseOffsetB = (monitorIndex * 2.71) + _rng.NextDouble() * 3.14;

            _patrolTargetNx = 0.42 + _rng.NextDouble() * 0.16;
            _patrolTargetNy = 0.42 + _rng.NextDouble() * 0.16;
            _patrolHoldTimer = 1.4 + _rng.NextDouble() * 2.2;
            _nextStaggerBlinkSeconds = 6.5 + (monitorIndex * 2.7) + _rng.NextDouble() * 4.5;
            CurrentPhase = MonitorGazePhase.AmbientPatrol;
        }

        public GazeSample Update(
            double dt,
            Rectangle thisBounds,
            Point cursorPos,
            double cursorSpeedPxPerSec,
            bool cursorIsOnThisMonitor,
            double activeMonitorNx,
            double activeMonitorNy,
            bool syncedSoftMode)
        {
            if (dt <= 0.0001) dt = 0.016;
            if (dt > 0.15) dt = 0.15;
            _clockSeconds += dt;

            bool triggerBlink = false;

            if (cursorIsOnThisMonitor)
            {
                double rawNx = Clamp01((double)(cursorPos.X - thisBounds.Left) / Math.Max(1, thisBounds.Width));
                double rawNy = Clamp01((double)(cursorPos.Y - thisBounds.Top) / Math.Max(1, thisBounds.Height));

                if (!_wasActive)
                {
                    _wasActive = true;
                    _timeSinceLeft = 0.0;
                    _activeBlend = 0.0;
                    _borderStationarySeconds = 0.0;
                }

                _activeBlend = Math.Min(1.0, _activeBlend + dt / 0.16);

                if (_activeBlend >= 0.999)
                {
                    _currentNx = rawNx;
                    _currentNy = rawNy;
                }
                else
                {
                    double k = 1.0 - Math.Exp(-18.0 * dt);
                    _currentNx = Lerp(_currentNx, rawNx, Math.Max(k, _activeBlend * 0.45));
                    _currentNy = Lerp(_currentNy, rawNy, Math.Max(k, _activeBlend * 0.45));
                }

                CurrentPhase = MonitorGazePhase.ActiveTracking;
                return new GazeSample
                {
                    Nx = _currentNx,
                    Ny = _currentNy,
                    Phase = CurrentPhase,
                    RequestBlink = false
                };
            }

            // Cursor is on another monitor.
            if (_wasActive)
            {
                _wasActive = false;
                _timeSinceLeft = 0.0;
                _borderStationarySeconds = 0.0;
                // Schedule a natural patrol target ready when the initial glance finishes.
                PickNextPatrolTarget(thisBounds, cursorPos, allowNeighborGlance: false);
            }
            else
            {
                _timeSinceLeft += dt;
            }

            if (syncedSoftMode)
            {
                // Expressive soft synchronized mode: mirrors active monitor motion gently within [0.22..0.78].
                double softNx = 0.22 + Clamp01(activeMonitorNx) * 0.56;
                double softNy = 0.22 + Clamp01(activeMonitorNy) * 0.56;

                // Add subtle breathing drift so it stays organic.
                softNx += Math.Sin(_clockSeconds * 0.75 + _phaseOffsetA) * 0.012;
                softNy += Math.Cos(_clockSeconds * 0.62 + _phaseOffsetB) * 0.010;

                double k = 1.0 - Math.Exp(-7.5 * dt);
                _currentNx = Lerp(_currentNx, Clamp(softNx, 0.18, 0.82), k);
                _currentNy = Lerp(_currentNy, Clamp(softNy, 0.18, 0.82), k);

                CurrentPhase = MonitorGazePhase.SoftSynced;
                return new GazeSample
                {
                    Nx = _currentNx,
                    Ny = _currentNy,
                    Phase = CurrentPhase,
                    RequestBlink = false
                };
            }

            // SmartAll mode: compute border proximity & neighbor direction.
            double edgeDistX = 0.0;
            if (cursorPos.X < thisBounds.Left)
                edgeDistX = thisBounds.Left - cursorPos.X;
            else if (cursorPos.X > thisBounds.Right)
                edgeDistX = cursorPos.X - thisBounds.Right;

            double edgeDistY = 0.0;
            if (cursorPos.Y < thisBounds.Top)
                edgeDistY = thisBounds.Top - cursorPos.Y;
            else if (cursorPos.Y > thisBounds.Bottom)
                edgeDistY = cursorPos.Y - thisBounds.Bottom;

            double edgeDistPx = Math.Sqrt(edgeDistX * edgeDistX + edgeDistY * edgeDistY);
            bool nearBorder = edgeDistPx <= 180.0;

            if (nearBorder && cursorSpeedPxPerSec < 85.0)
                _borderStationarySeconds += dt;
            else
                _borderStationarySeconds = Math.Max(0.0, _borderStationarySeconds - dt * 2.0);

            bool recentlyLeft = _timeSinceLeft < 1.85;
            bool briskNearBorder = nearBorder && (cursorSpeedPxPerSec > 240.0 || (edgeDistPx <= 95.0 && _borderStationarySeconds < 2.2));

            // Neighbor glance target: soft curious partial angle (0.28..0.34 if neighbor left, 0.66..0.72 if neighbor right).
            double neighborNx = ComputeSoftNeighborNx(thisBounds, cursorPos, edgeDistPx);
            double cursorRelY = Clamp((double)(cursorPos.Y - thisBounds.Top) / Math.Max(1, thisBounds.Height), 0.10, 0.90);
            double neighborNy = 0.50 + (cursorRelY - 0.50) * 0.42;

            // Always advance autonomous patrol timer so blending is seamless.
            _patrolHoldTimer -= dt;
            if (_patrolHoldTimer <= 0.0)
            {
                PickNextPatrolTarget(thisBounds, cursorPos, allowNeighborGlance: true);
            }

            // Gentle organic living micro-drift around current patrol fixation.
            double driftNx =
                Math.Sin(_clockSeconds * 0.53 + _phaseOffsetA) * 0.016 +
                Math.Sin(_clockSeconds * 1.17 + _phaseOffsetB) * 0.007;
            double driftNy =
                Math.Cos(_clockSeconds * 0.47 + _phaseOffsetB) * 0.014 +
                Math.Sin(_clockSeconds * 0.91 + _phaseOffsetA) * 0.006;

            double patrolNx = Clamp(_patrolTargetNx + driftNx, 0.28, 0.72);
            double patrolNy = Clamp(_patrolTargetNy + driftNy, 0.30, 0.70);

            double targetNx;
            double targetNy;
            double followSpeed;

            if (recentlyLeft || briskNearBorder)
            {
                // Smooth blend during the tail end of the initial 1.85s glance so transition into patrol is silky.
                double glanceWeight = 1.0;
                if (!briskNearBorder && _timeSinceLeft > 1.25)
                {
                    double t = Clamp01((_timeSinceLeft - 1.25) / 0.60);
                    glanceWeight = 1.0 - SmoothStep(t);
                }

                targetNx = Lerp(patrolNx, neighborNx, glanceWeight);
                targetNy = Lerp(patrolNy, neighborNy, glanceWeight);
                followSpeed = briskNearBorder ? 6.5 : 4.8;
                CurrentPhase = MonitorGazePhase.NeighborGlance;
            }
            else
            {
                targetNx = patrolNx;
                targetNy = patrolNy;
                followSpeed = _patrolDoingNeighborGlance ? 3.8 : 2.9;
                CurrentPhase = MonitorGazePhase.AmbientPatrol;
            }

            double smoothK = 1.0 - Math.Exp(-followSpeed * dt);
            _currentNx = Lerp(_currentNx, targetNx, smoothK);
            _currentNy = Lerp(_currentNy, targetNy, smoothK);

            // Stagger occasional natural blinks so inactive monitors never look robotically synchronized.
            if (_clockSeconds >= _nextStaggerBlinkSeconds)
            {
                _nextStaggerBlinkSeconds = _clockSeconds + 8.5 + _rng.NextDouble() * 7.5;
                triggerBlink = true;
            }

            return new GazeSample
            {
                Nx = _currentNx,
                Ny = _currentNy,
                Phase = CurrentPhase,
                RequestBlink = triggerBlink
            };
        }

        private void PickNextPatrolTarget(Rectangle thisBounds, Point cursorPos, bool allowNeighborGlance)
        {
            double roll = _rng.NextDouble();

            if (allowNeighborGlance && !_patrolDoingNeighborGlance && roll < 0.13)
            {
                // Occasional brief relaxed curious glance toward the neighbor monitor.
                _patrolDoingNeighborGlance = true;
                double baseNeighborNx = ComputeSoftNeighborNx(thisBounds, cursorPos, 110.0);
                _patrolTargetNx = Clamp(baseNeighborNx + (_rng.NextDouble() - 0.5) * 0.04, 0.28, 0.72);
                _patrolTargetNy = 0.42 + _rng.NextDouble() * 0.16;
                _patrolHoldTimer = 1.1 + _rng.NextDouble() * 0.9;
                return;
            }

            _patrolDoingNeighborGlance = false;

            if (roll < 0.35)
            {
                // Subtle micro-saccade near current fixation point.
                double dx = (_rng.NextDouble() - 0.5) * 0.14;
                double dy = (_rng.NextDouble() - 0.5) * 0.12;
                _patrolTargetNx = Clamp(_patrolTargetNx + dx, 0.30, 0.70);
                _patrolTargetNy = Clamp(_patrolTargetNy + dy, 0.32, 0.68);
                _patrolHoldTimer = 1.2 + _rng.NextDouble() * 1.5;
            }
            else
            {
                // Calm organic gaze fixation across its own screen center region [0.30..0.70] x [0.32..0.68].
                _patrolTargetNx = 0.31 + _rng.NextDouble() * 0.38;
                _patrolTargetNy = 0.33 + _rng.NextDouble() * 0.34;
                _patrolHoldTimer = 2.0 + _rng.NextDouble() * 2.6;
            }
        }

        private static double ComputeSoftNeighborNx(Rectangle thisBounds, Point cursorPos, double edgeDistPx)
        {
            double centerX = thisBounds.Left + thisBounds.Width * 0.5;
            double edgeFactor = Clamp01(edgeDistPx / 180.0);

            if (cursorPos.X < centerX)
            {
                // Neighbor is to the LEFT (e.g. Monitor 2 glancing softly left: 0.28 .. 0.34).
                return 0.28 + 0.06 * edgeFactor;
            }

            // Neighbor is to the RIGHT (e.g. Monitor 1 glancing softly right: 0.66 .. 0.72).
            return 0.72 - 0.06 * edgeFactor;
        }

        private static double Lerp(double a, double b, double t)
        {
            return a + (b - a) * t;
        }

        private static double SmoothStep(double t)
        {
            return t * t * (3.0 - 2.0 * t);
        }

        private static double Clamp01(double v)
        {
            if (v < 0.0) return 0.0;
            if (v > 1.0) return 1.0;
            return v;
        }

        private static double Clamp(double v, double min, double max)
        {
            if (v < min) return min;
            if (v > max) return max;
            return v;
        }
    }
}
