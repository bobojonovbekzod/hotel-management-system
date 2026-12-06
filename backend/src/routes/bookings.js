const express = require('express');
const { PrismaClient } = require('@prisma/client');
const { authenticate, authorize } = require('../middleware/auth');

const router = express.Router();
const prisma = new PrismaClient();

// GET /api/bookings - Bronlar ro'yxati
router.get('/', authenticate, async (req, res) => {
  try {
    const { branchId, status, date, startDate, endDate, bookingType, overdue } = req.query;
    
    const where = { companyId: req.user.companyId };
    if (req.user.role === 'admin' || req.user.role === 'director') {
      where.branchId = req.user.branchId;
    } else if (branchId && branchId !== 'all') {
      where.branchId = parseInt(branchId);
    }
    if (status === 'active_shift') {
      const targetBranchId = (req.user.role === 'admin' || req.user.role === 'director') ? req.user.branchId : (branchId && branchId !== 'all' ? parseInt(branchId) : null);
      if (targetBranchId) {
        const activeShift = await prisma.shift.findFirst({
          where: { branchId: targetBranchId, status: 'active', companyId: req.user.companyId }
        });
        if (activeShift) {
          where.OR = [
            { shiftId: activeShift.id },
            { status: 'active' }
          ];
        } else {
          where.status = 'active';
        }
      } else {
        where.status = 'active';
      }
    } else if (status) {
      where.status = status;
    }
    if (bookingType) where.bookingType = bookingType;
    if (overdue === 'true') {
      where.checkOutExpected = { lt: new Date() };
    }
    if (startDate || endDate) {
      where.createdAt = {};
      if (startDate) {
        const sDate = new Date(startDate);
        sDate.setHours(0, 0, 0, 0);
        where.createdAt.gte = sDate;
      }
      if (endDate) {
        const eDate = new Date(endDate);
        eDate.setHours(23, 59, 59, 999);
        where.createdAt.lte = eDate;
      }
    } else if (date) {
      const sDate = new Date(date);
      sDate.setHours(0, 0, 0, 0);
      const eDate = new Date(date);
      eDate.setHours(23, 59, 59, 999);
      where.createdAt = { gte: sDate, lte: eDate };
    }

    const bookings = await prisma.booking.findMany({
      where,
      include: {
        room: true,
        primaryGuest: true,
        admin: { select: { name: true, username: true } },
        branch: { select: { name: true } },
        additionalGuests: { include: { guest: true } },
        shift: true,
        payments: { orderBy: { createdAt: 'desc' } },
      },
      orderBy: { createdAt: 'desc' },
    });
    const now = new Date();
    const formattedBookings = bookings.map(b => ({
      ...b,
      isOverstay: b.status === 'active' && new Date(b.checkOutExpected) < now
    }));

    res.json({ success: true, data: formattedBookings });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: 'Server xatosi.' });
  }
});

// Helper to sanitize checkOutExpected against invalid years (e.g. 0005) or past dates
function sanitizeCheckOutDate(checkIn, checkOutExpected) {
  const inDate = checkIn ? new Date(checkIn) : new Date();
  let outDate = checkOutExpected ? new Date(checkOutExpected) : null;
  
  if (!outDate || isNaN(outDate.getTime()) || outDate.getFullYear() < 2020) {
    if (outDate && !isNaN(outDate.getTime())) {
      outDate.setFullYear(inDate.getFullYear());
    } else {
      outDate = new Date(inDate.getTime() + 24 * 3600 * 1000);
    }
  }
  
  if (outDate <= inDate) {
    outDate = new Date(inDate.getTime() + 24 * 3600 * 1000);
  }
  return outDate;
}

// Hech qachon yopilgan smenaga kirim/bron yozmaslik uchun faqat status === 'active' bo'lgan smenani qaytaradi
async function resolveActiveShiftId(user, branchId, candidateShiftId = null) {
  const targetBranchId = branchId ? parseInt(branchId) : (user?.branchId || null);

  if (candidateShiftId) {
    const candidate = await prisma.shift.findFirst({
      where: {
        id: parseInt(candidateShiftId),
        status: 'active',
        ...(targetBranchId ? { branchId: targetBranchId } : {}),
        ...(user?.role === 'admin' ? { adminId: user.id } : {})
      },
      select: { id: true }
    });
    if (candidate) return candidate.id;
  }

  if (user?.id) {
    const ownActive = await prisma.shift.findFirst({
      where: {
        adminId: user.id,
        status: 'active',
        ...(targetBranchId ? { branchId: targetBranchId } : {})
      },
      orderBy: { startTime: 'desc' },
      select: { id: true }
    });
    if (ownActive) return ownActive.id;
  }

  if (targetBranchId && user?.role !== 'admin') {
    const branchActive = await prisma.shift.findFirst({
      where: { branchId: targetBranchId, status: 'active' },
      orderBy: { startTime: 'desc' },
      select: { id: true }
    });
    if (branchActive) return branchActive.id;
  }

  return null;
}

// POST /api/bookings - Yangi bron (Check-in)
router.post('/', authenticate, authorize('admin', 'director', 'owner'), async (req, res) => {
  try {
    const {
      roomId, checkIn, checkOutExpected, totalPrice, notes, shiftId,
      primaryGuest, additionalGuests, payments, bookingType, monthlyFee, rentEntireRoom,
      isSalesChannel
    } = req.body;

    if ((payments || []).some(p => parseFloat(p.amount) > 0 && !['cash', 'terminal', 'qrcode', 'transfer', 'perechisleniya', 'valyuta_hisob'].includes(p.method))) {
      return res.status(400).json({ success: false, message: "To'lov usulini tanlang" });
    }

    // Xonani tekshirish
    const room = await prisma.room.findUnique({ where: { id: parseInt(roomId) } });
    if (!room) return res.status(404).json({ success: false, message: 'Xona topilmadi.' });

    const activeShiftId = await resolveActiveShiftId(req.user, req.user.branchId || room.branchId, shiftId);
    if (req.user.role === 'admin' && !activeShiftId) {
      return res.status(403).json({ success: false, message: 'Avval smena boshlang!' });
    }

    // Active bronlar sonini tekshirish
    const activeCount = await prisma.booking.count({
      where: { roomId: parseInt(roomId), status: 'active' }
    });

    const isHostelBooking = bookingType === 'hostel';

    if (isHostelBooking) {
      if (room.status === 'maintenance') {
        return res.status(400).json({ success: false, message: 'Bu xona ta\'mirlashda.' });
      }
      if (activeCount >= room.capacity) {
        return res.status(400).json({ success: false, message: 'Bu xonada boshqa bo\'sh o\'rin yo\'q.' });
      }
    } else {
      if (room.status === 'occupied' || room.status === 'cleaning' || room.status === 'maintenance') {
        return res.status(400).json({ success: false, message: 'Bu xona band yoki tozalashda.' });
      }
    }

    // Telefon yoki pasport bo'yicha mehmonning hozirda faol broni borligini tekshirish
    const phoneClean = (primaryGuest?.phone || '').trim();
    const passportClean = (primaryGuest?.passportNumber || '').trim();

    const guestFilter = [];
    const phoneDigits = phoneClean.replace(/\D/g, '');
    if (phoneDigits.length >= 7) {
      const searchPart = phoneDigits.slice(-7);
      guestFilter.push({ phone: { contains: searchPart } });
    }
    if (passportClean.length >= 4) {
      guestFilter.push({ passportNumber: { equals: passportClean, mode: 'insensitive' } });
    }

    if (guestFilter.length > 0 && !req.body.forceDuplicate) {
      const activeBooking = await prisma.booking.findFirst({
        where: {
          companyId: req.user.companyId,
          status: 'active',
          primaryGuest: { OR: guestFilter }
        },
        include: {
          room: true,
          branch: true,
          primaryGuest: true
        },
        orderBy: { createdAt: 'desc' }
      });

      if (activeBooking) {
        const debt = activeBooking.totalPrice - activeBooking.paidAmount;
        return res.status(400).json({
          success: false,
          hasActiveBooking: true,
          activeBookingId: activeBooking.id,
          activeRoomNumber: activeBooking.room?.roomNumber,
          message: `Diqqat! Ushbu mehmon (${activeBooking.primaryGuest.firstName} ${activeBooking.primaryGuest.lastName}) hozirda ${activeBooking.room?.roomNumber}-xonada joylashgan (Status: Faol${debt > 0 ? `, Qarz: ${debt.toLocaleString()} so'm` : ''}). Agar to'lov yoki qarzni yopish bo'lsa, yangi xonaga bron ochmang — mavjud ${activeBooking.room?.roomNumber}-xona broniga "To'lov qo'shish" qiling!`
        });
      }
    }

    // Mehmonni topish yoki yaratish
    let createdGuest = null;
    if (guestFilter.length > 0) {
      createdGuest = await prisma.guest.findFirst({
        where: {
          companyId: req.user.companyId,
          OR: guestFilter
        }
      });
    }

    if (!createdGuest) {
      createdGuest = await prisma.guest.create({
        data: {
          companyId: req.user.companyId,
          firstName: primaryGuest.firstName,
          lastName: primaryGuest.lastName,
          phone: primaryGuest.phone || null,
          passportNumber: primaryGuest.passportNumber || null,
          nationality: primaryGuest.nationality || 'UZ',
        },
      });
    } else {
      createdGuest = await prisma.guest.update({
        where: { id: createdGuest.id },
        data: {
          firstName: primaryGuest.firstName || createdGuest.firstName,
          lastName: primaryGuest.lastName || createdGuest.lastName,
          phone: primaryGuest.phone || createdGuest.phone,
          passportNumber: primaryGuest.passportNumber || createdGuest.passportNumber,
          nationality: primaryGuest.nationality || createdGuest.nationality,
        }
      });
    }

    // Smena turini aniqlash
    const checkInTime = new Date(checkIn);
    const hour = checkInTime.getHours();
    const shiftType = (hour >= 8 && hour < 19) ? 'morning' : 'night';

    // Calculate total paid amount and determine primary payment method
    let totalPaid = 0;
    let mainPaymentMethod = 'cash';
    if (payments && payments.length > 0) {
      totalPaid = payments.reduce((sum, p) => sum + parseFloat(p.amount), 0);
      mainPaymentMethod = payments.length > 1 ? 'mixed' : payments[0].method;
    }

    // Bronni yaratish
    const booking = await prisma.booking.create({
      data: {
        companyId: req.user.companyId,
        branchId: req.user.branchId || parseInt(room.branchId),
        roomId: parseInt(roomId),
        primaryGuestId: createdGuest.id,
        adminId: req.user.id,
        shiftId: activeShiftId,
        checkIn: new Date(checkIn),
        checkOutExpected: sanitizeCheckOutDate(checkIn, checkOutExpected),
        totalPrice: parseFloat(totalPrice),
        monthlyFee: monthlyFee ? parseFloat(monthlyFee) : null,
        paidAmount: totalPaid,
        paymentMethod: mainPaymentMethod,
        shiftType,
        notes,
        bookingType: bookingType || 'daily',
        isSalesChannel: Boolean(isSalesChannel)
      },
    });

    // Payments yozish
    if (payments && payments.length > 0) {
      for (const p of payments) {
        await prisma.payment.create({
          data: {
            bookingId: booking.id,
            amount: parseFloat(p.amount),
            method: p.method,
            shiftId: activeShiftId,
            periodStart: p.periodStart ? new Date(p.periodStart) : null,
            periodEnd: p.periodEnd ? new Date(p.periodEnd) : null,
          }
        });
      }
    }

    // Qo'shimcha mehmonlarni qo'shish
    if (additionalGuests && additionalGuests.length > 0) {
      for (const guestData of additionalGuests) {
        const addGuest = await prisma.guest.create({
          data: {
            companyId: req.user.companyId,
            firstName: guestData.firstName,
            lastName: guestData.lastName,
            phone: guestData.phone || null,
            passportNumber: guestData.passportNumber || null,
          },
        });
        await prisma.bookingGuest.create({
          data: { 
            bookingId: booking.id, 
            guestId: addGuest.id,
            relation: guestData.relation || null
          },
        });
      }
    }


    // Smenaga tushum qo'shish
    if (activeShiftId && totalPaid > 0) {
      await prisma.shift.update({
        where: { id: activeShiftId },
        data: {
          totalIncome: { increment: totalPaid },
          totalBookings: { increment: 1 },
        },
      });
    } else if (activeShiftId) {
      await prisma.shift.update({
        where: { id: activeShiftId },
        data: {
          totalBookings: { increment: 1 },
        },
      });
    }

    // Xona holatini yangilash (Hybrid mantiq)
    const isNowOccupied = rentEntireRoom || (activeCount + 1 >= room.capacity);
    const newRoomStatus = isNowOccupied ? 'occupied' : 'available';

    if (newRoomStatus !== room.status) {
      await prisma.room.update({
        where: { id: parseInt(roomId) },
        data: { status: newRoomStatus }
      });
    }

    // Real vaqtda yangilash
    const branchId = req.user.branchId || room.branchId;
    req.io.to(`branch-${branchId}`).emit('booking-created', { roomId: parseInt(roomId), booking });
    req.io.to(`branch-${branchId}`).emit('room-status-changed', { roomId: parseInt(roomId), status: newRoomStatus });

    const fullBooking = await prisma.booking.findUnique({
      where: { id: booking.id },
      include: { room: true, primaryGuest: true, additionalGuests: { include: { guest: true } }, payments: { orderBy: { createdAt: 'desc' } } },
    });

    res.status(201).json({ success: true, data: fullBooking, message: 'Mehmon muvaffaqiyatli ro\'yxatga olindi!' });
  } catch (error) {
    console.error('Booking create error:', error);
    res.status(500).json({ success: false, message: 'Server xatosi.' });
  }
});

// POST /api/bookings/reserve - Oldindan bron qilish
router.post('/reserve', authenticate, authorize('admin', 'director', 'owner'), async (req, res) => {
  try {
    const { roomId, firstName, lastName, phone, passportNumber, checkIn, checkOutExpected, totalPrice, advanceAmount, paymentMethod, shiftId, checkInTbd, notes } = req.body;

    // Avans to'lovi smenaga bog'lanishi uchun adminning faol smenasi (shiftId yuborilmagan bo'lsa shu ishlatiladi)
    let currentShiftId = null;
    const activeShift = await prisma.shift.findFirst({ where: { adminId: req.user.id, status: 'active' } });
    if (activeShift) currentShiftId = activeShift.id;
    
    // Telefon yoki pasport bo'yicha mehmonning hozirda faol broni borligini tekshirish
    const phoneClean = (phone || '').trim();
    const passportClean = (passportNumber || '').trim();

    const guestFilter = [];
    const phoneDigits = phoneClean.replace(/\D/g, '');
    if (phoneDigits.length >= 7) {
      const searchPart = phoneDigits.slice(-7);
      guestFilter.push({ phone: { contains: searchPart } });
    }
    if (passportClean.length >= 4) {
      guestFilter.push({ passportNumber: { equals: passportClean, mode: 'insensitive' } });
    }

    if (guestFilter.length > 0 && !req.body.forceDuplicate) {
      const activeBooking = await prisma.booking.findFirst({
        where: {
          companyId: req.user.companyId,
          status: 'active',
          primaryGuest: { OR: guestFilter }
        },
        include: { room: true, primaryGuest: true }
      });

      if (activeBooking) {
        const debt = activeBooking.totalPrice - activeBooking.paidAmount;
        return res.status(400).json({
          success: false,
          hasActiveBooking: true,
          activeBookingId: activeBooking.id,
          activeRoomNumber: activeBooking.room?.roomNumber,
          message: `Diqqat! Ushbu mehmon (${activeBooking.primaryGuest.firstName} ${activeBooking.primaryGuest.lastName}) hozirda ${activeBooking.room?.roomNumber}-xonada joylashgan (Status: Faol${debt > 0 ? `, Qarz: ${debt.toLocaleString()} so'm` : ''}). Agar to'lov bo'lsa, yangi bron ochmang — mavjud ${activeBooking.room?.roomNumber}-xona broniga "To'lov qo'shish" qiling!`
        });
      }
    }

    let guest = null;
    if (guestFilter.length > 0) {
      guest = await prisma.guest.findFirst({
        where: { companyId: req.user.companyId, OR: guestFilter }
      });
    }

    if (!guest) {
      guest = await prisma.guest.create({
        data: {
          companyId: req.user.companyId,
          firstName,
          lastName,
          phone: phone || null,
          passportNumber: passportNumber || null
        }
      });
    }

    const room = await prisma.room.findUnique({ where: { id: parseInt(roomId) } });
    if (!room || room.companyId !== req.user.companyId
      || ((req.user.role === 'admin' || req.user.role === 'director') && room.branchId !== req.user.branchId)) {
      return res.status(404).json({ success: false, message: 'Xona topilmadi.' });
    }

    const validShiftId = await resolveActiveShiftId(req.user, req.user.branchId || room.branchId, shiftId || currentShiftId);
    if (parseFloat(advanceAmount) > 0 && req.user.role === 'admin' && !validShiftId) {
      return res.status(403).json({ success: false, message: 'Avval smena boshlang!' });
    }

    const booking = await prisma.booking.create({
      data: {
        companyId: req.user.companyId,
        branchId: req.user.branchId || room.branchId,
        roomId: parseInt(roomId),
        primaryGuestId: guest.id,
        adminId: req.user.id,
        shiftId: validShiftId,
        checkIn: new Date(checkIn),
        checkOutExpected: sanitizeCheckOutDate(checkIn, checkOutExpected),
        totalPrice: parseFloat(totalPrice),
        paidAmount: parseFloat(advanceAmount),
        status: 'reserved',
        bookingType: 'daily',
        checkInTbd: !!checkInTbd,
        notes: typeof notes === 'string' ? notes.trim().slice(0, 500) || null : null,
        paymentMethod: parseFloat(advanceAmount) > 0 ? paymentMethod : null
      }
    });

    if (parseFloat(advanceAmount) > 0) {
      await prisma.payment.create({
        data: {
          bookingId: booking.id,
          amount: parseFloat(advanceAmount),
          method: paymentMethod,
          shiftId: validShiftId,
          type: 'advance'
        }
      });

      if (validShiftId) {
        await prisma.shift.update({
          where: { id: validShiftId },
          data: { totalIncome: { increment: parseFloat(advanceAmount) } }
        });
      }
    }

    res.status(201).json({ success: true, data: booking, message: 'Xona muvaffaqiyatli bron qilindi!' });
  } catch (error) {
    console.error('Reserve error:', error);
    res.status(500).json({ success: false, message: 'Server xatosi.' });
  }
});

// POST /api/bookings/:id/payments - Add extra payments
router.post('/:id/payments', authenticate, authorize('admin', 'director', 'owner'), async (req, res) => {
  try {
    const bookingId = parseInt(req.params.id);
    const { amount, method, periodStart, periodEnd } = req.body;
    const payAmount = Number(amount);
    if (!Number.isFinite(payAmount) || payAmount <= 0) {
      return res.status(400).json({ success: false, message: "To'lov summasi 0 dan katta bo'lishi kerak" });
    }
    
    let currentShiftId = null;
    const activeShift = await prisma.shift.findFirst({ where: { adminId: req.user.id, status: 'active' } });
    if (activeShift) currentShiftId = activeShift.id;

    if (req.user.role === 'admin' && !currentShiftId) {
      return res.status(403).json({ success: false, message: 'Avval smena boshlang!' });
    }

    const booking = await prisma.booking.findUnique({ where: { id: bookingId } });
    if (!booking || booking.companyId !== req.user.companyId
      || ((req.user.role === 'admin' || req.user.role === 'director') && booking.branchId !== req.user.branchId)) {
      return res.status(404).json({ success: false, message: 'Bron topilmadi' });
    }

    const payment = await prisma.payment.create({
      data: {
        bookingId,
        amount: payAmount,
        method,
        shiftId: currentShiftId,
        periodStart: periodStart ? new Date(periodStart) : null,
        periodEnd: periodEnd ? new Date(periodEnd) : null,
      }
    });

    const updateData = {
      paidAmount: { increment: payAmount },
      paymentMethod: booking.paidAmount > 0 && booking.paymentMethod !== method ? 'mixed' : method
    };

    if (periodEnd && booking.bookingType === 'monthly') {
      // Agar oylik ijara bo'lsa va to'lov qilingan davr oxiri bo'lsa, checkOutExpected ni suramiz
      // Avvalroq to'langan davrdan uzoqroq bo'lsa almashtiramiz
      const newEndDate = new Date(periodEnd);
      if (!booking.checkOutExpected || newEndDate > booking.checkOutExpected) {
        updateData.checkOutExpected = newEndDate;
        
        // Agar muddat uzaytirilayotgan bo'lsa, totalPrice ni oylik to'lov summasiga (yoki to'langan summaga) ko'paytiramiz
        // Bu ijarachini qarzini to'g'ri hisoblash uchun kerak.
        // Aslida ijarachi qancha to'lashidan qat'iy nazar oylik tarif qo'shilishi kerak, lekin hozircha amount ni qo'shamiz
        // Yoki eng yaxshisi booking.monthlyFee ni qo'shishdir. Agar admin shunchaki qarzini to'layotgan bo'lsa periodEnd jo'natmasligi kerak.
        // Hozirgi dizaynda agar periodEnd jo'natilsa, yangi oyga to'lov qilyapti deb hisoblanib totalPrice oshadi
        if (booking.monthlyFee) {
           updateData.totalPrice = { increment: booking.monthlyFee };
        } else {
           updateData.totalPrice = { increment: payAmount };
        }
      }
    }

    const updatedBooking = await prisma.booking.update({
      where: { id: bookingId },
      data: updateData
    });

    // Update shift income
    if (currentShiftId) {
      await prisma.shift.update({
        where: { id: currentShiftId },
        data: { totalIncome: { increment: payAmount } },
      });
    }

    res.json({ success: true, data: { payment, booking: updatedBooking }, message: "To'lov qabul qilindi" });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Server xatosi.' });
  }
});

// POST /api/bookings/:id/penalty - Add penalty charge
router.post('/:id/penalty', authenticate, authorize('admin', 'director', 'owner'), async (req, res) => {
  try {
    const bookingId = parseInt(req.params.id);
    const { amount, method, description } = req.body;
    
    const penaltyAmount = parseFloat(amount);
    if (!penaltyAmount || isNaN(penaltyAmount) || penaltyAmount <= 0) {
      return res.status(400).json({ success: false, message: "Jarima summasi noto'g'ri kiritildi." });
    }

    const booking = await prisma.booking.findUnique({ where: { id: bookingId } });
    if (!booking) return res.status(404).json({ success: false, message: 'Bron topilmadi' });

    // Hozirgi adminga tegishli faol smenani aniqlaymiz
    let activeShift = await prisma.shift.findFirst({
      where: { adminId: req.user.id, status: 'active' }
    });

    // Agar direktor/egasi bo'lsa va o'zida smena bo'lmasa, filialdagi faol smenani olamiz
    if (!activeShift && (req.user.role === 'director' || req.user.role === 'owner')) {
      activeShift = await prisma.shift.findFirst({
        where: { branchId: booking.branchId, status: 'active' }
      });
    }

    if (!activeShift && req.user.role === 'admin') {
      return res.status(400).json({
        success: false,
        message: "Sizda hozir faol smena ochilmagan! Jarimani kassa tushumiga kiritish uchun avval smenangizni oching."
      });
    }

    const currentShiftId = activeShift ? activeShift.id : null;

    // Jarima narxini va to'lovni tranzaksiya ichida yangilaymiz
    const [payment, updatedBooking] = await prisma.$transaction(async (tx) => {
      const p = await tx.payment.create({
        data: {
          bookingId,
          amount: penaltyAmount,
          method: method || 'cash',
          shiftId: currentShiftId,
          type: 'penalty',
          description: description || null
        }
      });

      const b = await tx.booking.update({
        where: { id: bookingId },
        data: {
          totalPrice: { increment: penaltyAmount },
          paidAmount: { increment: penaltyAmount }
        },
        include: {
          room: true,
          primaryGuest: true,
          admin: { select: { name: true, username: true } },
          branch: { select: { name: true } },
          additionalGuests: { include: { guest: true } },
          shift: true,
          payments: { orderBy: { createdAt: 'desc' } }
        }
      });

      if (currentShiftId) {
        await tx.shift.update({
          where: { id: currentShiftId },
          data: {
            totalIncome: { increment: penaltyAmount },
            totalPenalties: { increment: penaltyAmount }
          }
        });
      }

      return [p, b];
    });

    res.json({
      success: true,
      data: updatedBooking,
      payment,
      message: "Jarima qabul qilindi va joriy smena kassasiga kiritildi."
    });
  } catch (error) {
    console.error('Penalty error:', error);
    res.status(500).json({ success: false, message: 'Server xatosi.' });
  }
});

// POST /api/bookings/:id/extend - Muddatni uzaytirish
router.post('/:id/extend', authenticate, authorize('admin', 'director', 'owner'), async (req, res) => {
  try {
    const bookingId = parseInt(req.params.id);
    const { newCheckOutDate, additionalPrice, paymentAmount, paymentMethod } = req.body;
    
    let currentShiftId = null;
    const activeShift = await prisma.shift.findFirst({ where: { adminId: req.user.id, status: 'active' } });
    if (activeShift) currentShiftId = activeShift.id;

    if (req.user.role === 'admin' && !currentShiftId) {
      return res.status(403).json({ success: false, message: 'Avval smena boshlang!' });
    }

    const booking = await prisma.booking.findUnique({ where: { id: bookingId }, include: { room: true } });
    if (!booking || booking.companyId !== req.user.companyId
      || ((req.user.role === 'admin' || req.user.role === 'director') && booking.branchId !== req.user.branchId)) {
      return res.status(404).json({ success: false, message: 'Bron topilmadi' });
    }

    const newOut = new Date(newCheckOutDate);
    const extraPrice = parseFloat(additionalPrice) || 0;
    if (isNaN(newOut.getTime()) || newOut.getTime() <= Date.now()) {
      return res.status(400).json({ success: false, message: "Yangi chiqish vaqti kelajakda bo'lishi kerak." });
    }
    if (extraPrice < 0 || (paymentAmount !== undefined && paymentAmount !== null && paymentAmount !== '' && !(parseFloat(paymentAmount) >= 0))) {
      return res.status(400).json({ success: false, message: "Summa noto'g'ri." });
    }

    // Avtomatik chiqarish (auto-checkout) vaqti tugagan zahoti mehmonni chiqarib yuboradi. Admin shundan keyin uzaytirsa,
    // mehmon ichkarida bo'lishi mumkin: yaqinda chiqarilgan bronni, xona hali bo'sh bo'lsa, qayta faollashtiramiz.
    let reopen = false;
    if (booking.status === 'checked_out') {
      const recentlyOut = booking.checkOutActual && Date.now() - new Date(booking.checkOutActual).getTime() < 12 * 3600 * 1000;
      const busy = await prisma.booking.count({ where: { roomId: booking.roomId, status: 'active', id: { not: booking.id } } });
      if (!recentlyOut || busy > 0) {
        return res.status(400).json({ success: false, message: busy > 0
          ? "Bu bron allaqachon chiqarilgan va xonaga boshqa mehmon joylashgan. Yangi bron oching."
          : "Bu bron allaqachon chiqarilgan. Mehmon qaytgan bo'lsa, yangi bron oching." });
      }
      reopen = true;
    } else if (booking.status !== 'active') {
      return res.status(400).json({ success: false, message: 'Faqat faol bronni uzaytirish mumkin.' });
    }

    // Payment if any
    let addedPaid = 0;
    if (paymentAmount && parseFloat(paymentAmount) > 0) {
      addedPaid = parseFloat(paymentAmount);
      await prisma.payment.create({
        data: { bookingId, amount: addedPaid, method: paymentMethod || 'cash', shiftId: currentShiftId }
      });
      
      if (currentShiftId) {
        await prisma.shift.update({
          where: { id: currentShiftId },
          data: { totalIncome: { increment: addedPaid } }
        });
      }
    }

    const updatedBooking = await prisma.booking.update({
      where: { id: bookingId },
      data: {
        checkOutExpected: newOut,
        totalPrice: { increment: extraPrice },
        paidAmount: { increment: addedPaid },
        ...(reopen ? { status: 'active', checkOutActual: null } : {}),
      }
    });
    if (reopen) {
      await prisma.room.update({ where: { id: booking.roomId }, data: { status: 'occupied' } });
      req.io?.to(`branch-${booking.branchId}`).emit('room-status-changed', { roomId: booking.roomId, status: 'occupied' });
      console.log(`[EXTEND] Bron #${booking.id} chiqarilgandan keyin uzaytirildi, qayta faollashtirildi (${req.user.name})`);
    }

    res.json({ success: true, data: updatedBooking, message: reopen ? "Muddat uzaytirildi, mehmon qayta faollashtirildi" : "Muddat uzaytirildi" });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Server xatosi.' });
  }
});

// POST /api/bookings/:id/guests - Add companion
router.post('/:id/guests', authenticate, authorize('admin', 'director', 'owner'), async (req, res) => {
  try {
    const bookingId = parseInt(req.params.id);
    const { firstName, lastName, phone, passportNumber } = req.body;

    const guest = await prisma.guest.create({
      data: {
        companyId: req.user.companyId,
        firstName, lastName, phone, passportNumber
      }
    });

    await prisma.bookingGuest.create({
      data: { bookingId, guestId: guest.id }
    });

    res.json({ success: true, message: "Hamroh qo'shildi" });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Server xatosi.' });
  }
});

// DELETE /api/bookings/:id/guests/:guestId - Remove companion
router.delete('/:id/guests/:guestId', authenticate, authorize('admin', 'director', 'owner'), async (req, res) => {
  try {
    const bookingId = parseInt(req.params.id);
    const guestId = parseInt(req.params.guestId);

    await prisma.bookingGuest.deleteMany({
      where: {
        bookingId: bookingId,
        guestId: guestId
      }
    });

    res.json({ success: true, message: "Hamroh o'chirildi" });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Server xatosi.' });
  }
});

// PUT /api/bookings/:id/transfer - Xonani almashtirish
router.put('/:id/transfer', authenticate, authorize('admin', 'director', 'owner'), async (req, res) => {
  try {
    const bookingId = parseInt(req.params.id);
    const { newRoomId, additionalPrice } = req.body;

    const booking = await prisma.booking.findUnique({
      where: { id: bookingId, companyId: req.user.companyId },
      include: { additionalGuests: true }
    });

    if (!booking) return res.status(404).json({ success: false, message: 'Bron topilmadi.' });

    const newRoom = await prisma.room.findUnique({ where: { id: parseInt(newRoomId) } });
    if (!newRoom || newRoom.status === 'maintenance' || newRoom.status === 'cleaning') {
      return res.status(400).json({ success: false, message: "Tanlangan xona ta'mirlashda/tozalashda yoki mavjud emas." });
    }

    // Yangi xonadagi mehmonlar va o'rinlar sonini aniqlash
    const currentGuestsCount = 1 + (booking.additionalGuests ? booking.additionalGuests.length : 0);
    const activeBookingsInNewRoom = await prisma.booking.findMany({
      where: { roomId: parseInt(newRoomId), status: 'active', id: { not: bookingId } },
      include: { additionalGuests: true }
    });

    const existingGuestsCount = activeBookingsInNewRoom.reduce((sum, b) => sum + 1 + (b.additionalGuests ? b.additionalGuests.length : 0), 0);
    const totalGuestsInNewRoom = existingGuestsCount + currentGuestsCount;
    const maxCapacity = newRoom.capacity || 1;

    if (totalGuestsInNewRoom > maxCapacity) {
      return res.status(400).json({ success: false, message: `Tanlangan xonada yetarli bo'sh o'rin yo'q (${existingGuestsCount}/${maxCapacity} to'la).` });
    }

    // Eski xonada boshqa aktiv mehmon bor-yo'qligini tekshirish
    const activeBookingsInOldRoom = await prisma.booking.findMany({
      where: { roomId: booking.roomId, status: 'active', id: { not: bookingId } }
    });
    if (activeBookingsInOldRoom.length === 0) {
      await prisma.room.update({
        where: { id: booking.roomId },
        data: { status: 'cleaning' }
      });
    }

    // Yangi xonaning holatini yangilash
    await prisma.room.update({
      where: { id: parseInt(newRoomId) },
      data: { status: 'occupied' }
    });

    const extraAmount = parseFloat(additionalPrice || 0);

    // Booking ni yangilash
    const updatedBooking = await prisma.booking.update({
      where: { id: bookingId },
      data: {
        roomId: parseInt(newRoomId),
        totalPrice: { increment: extraAmount },
        paidAmount: { increment: extraAmount }
      }
    });

    if (extraAmount > 0) {
      const activeShiftId = await resolveActiveShiftId(req.user, booking.branchId, req.body.shiftId);
      if (req.user.role === 'admin' && !activeShiftId) {
        return res.status(403).json({ success: false, message: 'Avval smena boshlang!' });
      }

      await prisma.payment.create({
        data: {
          bookingId,
          amount: extraAmount,
          method: req.body.paymentMethod || 'cash',
          shiftId: activeShiftId,
          description: "Xona almashtirish qo'shimcha to'lovi"
        }
      });

      if (activeShiftId) {
        await prisma.shift.update({
          where: { id: activeShiftId },
          data: { totalIncome: { increment: extraAmount } }
        });
      }
    }

    if (req.io) {
      const oldRoomStatus = activeBookingsInOldRoom.length === 0 ? 'cleaning' : 'occupied';
      req.io.to(`branch-${booking.branchId}`).emit('room-status-changed', { roomId: booking.roomId, status: oldRoomStatus });
      req.io.to(`branch-${booking.branchId}`).emit('room-status-changed', { roomId: parseInt(newRoomId), status: 'occupied' });
    }

    res.json({ success: true, data: updatedBooking, message: "Xona muvaffaqiyatli almashtirildi!" });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: 'Server xatosi.' });
  }
});

// PUT /api/bookings/:id/checkout - Check-out
router.put('/:id/checkout', authenticate, authorize('admin', 'director', 'owner'), async (req, res) => {
  try {
    const bookingId = parseInt(req.params.id);

    const booking = await prisma.booking.findUnique({
      where: { id: bookingId, companyId: req.user.companyId },
      include: { room: true },
    });
    if (!booking) return res.status(404).json({ success: false, message: 'Bron topilmadi.' });

    // Chiqish paytida olingan qo'shimcha to'lov (bo'lsa) smena kassasiga yoziladi
    const { additionalPayment, paymentMethod } = req.body || {};
    const extraPaid = parseFloat(additionalPayment) || 0;
    if (extraPaid < 0) {
      return res.status(400).json({ success: false, message: "To'lov summasi noto'g'ri." });
    }
    const extraMethod = ['cash', 'terminal', 'qrcode', 'transfer', 'perechisleniya', 'valyuta_hisob'].includes(paymentMethod) ? paymentMethod : 'cash';
    const extraShiftId = extraPaid > 0 ? await activeShiftIdOf(req.user) : null;
    if (extraPaid > 0 && !extraShiftId && req.user.role === 'admin') {
      return res.status(403).json({ success: false, message: 'Avval smena boshlang!' });
    }

    const updatedBooking = await prisma.$transaction(async (tx) => {
      if (extraPaid > 0) {
        await tx.payment.create({ data: { bookingId, amount: extraPaid, method: extraMethod, shiftId: extraShiftId } });
        if (extraShiftId) {
          await tx.shift.update({ where: { id: extraShiftId }, data: { totalIncome: { increment: extraPaid } } });
        }
      }
      return tx.booking.update({
        where: { id: bookingId },
        data: {
          status: 'checked_out',
          checkOutActual: new Date(),
          ...(extraPaid > 0 ? {
            paidAmount: { increment: extraPaid },
            paymentMethod: booking.paidAmount > 0 && booking.paymentMethod !== extraMethod ? 'mixed' : extraMethod,
          } : {}),
        },
      });
    });

    // Qolgan faol bronlar borligini tekshirish
    const remainingActiveCount = await prisma.booking.count({
      where: {
        roomId: booking.roomId,
        status: 'active',
        id: { not: bookingId }
      }
    });

    const capacity = booking.room?.capacity || 1;
    let newRoomStatus = 'cleaning';
    if (remainingActiveCount > 0) {
      newRoomStatus = remainingActiveCount >= capacity ? 'occupied' : 'available';
    }

    // Xona holatini yangilash
    await prisma.room.update({
      where: { id: booking.roomId },
      data: { status: newRoomStatus },
    });

    req.io.to(`branch-${booking.branchId}`).emit('booking-checked-out', { bookingId, roomId: booking.roomId });
    req.io.to(`branch-${booking.branchId}`).emit('room-status-changed', { roomId: booking.roomId, status: newRoomStatus });

    res.json({ success: true, data: updatedBooking, message: 'Mehmon muvaffaqiyatli chiqdi!' });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: 'Server xatosi.' });
  }
});

// Bron shu foydalanuvchining kompaniyasi/filialiga tegishlimi (admin/direktor faqat o'z filiali)
const ownsBooking = (user, booking) => booking
  && booking.companyId === user.companyId
  && !((user.role === 'admin' || user.role === 'director') && booking.branchId !== user.branchId);

const DAY_MS = 24 * 3600 * 1000;
const startOfDayMs = (d) => Math.floor(d.getTime() / DAY_MS) * DAY_MS;
const PAY_METHODS = ['cash', 'terminal', 'qrcode'];

async function activeShiftIdOf(user) {
  const sh = await prisma.shift.findFirst({ where: { adminId: user.id, status: 'active' }, select: { id: true } });
  return sh ? sh.id : null;
}

// PUT /api/bookings/:id/cancel
// Kutishdagi bronda zaklad bo'lsa, body: { refundAmount, refundMethod, refundSource: 'current'|'other', refundDate }
router.put('/:id/cancel', authenticate, authorize('admin', 'director', 'owner'), async (req, res) => {
  try {
    const bookingId = parseInt(req.params.id);
    const booking = await prisma.booking.findUnique({ where: { id: bookingId }, include: { primaryGuest: true, room: true } });

    if (!ownsBooking(req.user, booking)) return res.status(404).json({ success: false, message: 'Bron topilmadi.' });
    if (booking.status !== 'active' && booking.status !== 'reserved') {
      return res.status(400).json({ success: false, message: "Bu bron allaqachon yopilgan yoki bekor qilingan." });
    }

    // Zakladni qaytarish (faqat kutishdagi bron): pul kassadan chiqadi, xarajat sifatida yoziladi
    const refund = booking.status === 'reserved' ? (parseFloat(req.body.refundAmount) || 0) : 0;
    let refundNote = '';
    let refundData = null;
    if (refund > 0) {
      if (refund > booking.paidAmount) {
        return res.status(400).json({ success: false, message: `Qaytariladigan summa zakladdan (${booking.paidAmount.toLocaleString()} so'm) oshmasligi kerak.` });
      }
      const method = PAY_METHODS.includes(req.body.refundMethod) ? req.body.refundMethod : 'cash';
      const source = req.body.refundSource === 'other' ? 'other' : 'current';
      let shiftId = null;
      let expenseDate = new Date();
      if (source === 'current') {
        shiftId = await activeShiftIdOf(req.user);
        if (!shiftId && req.user.role === 'admin') {
          return res.status(403).json({ success: false, message: 'Zakladni qaytarish uchun avval smena boshlang.' });
        }
      } else {
        const d = new Date(req.body.refundDate);
        if (isNaN(d.getTime()) || d.getTime() > Date.now() + DAY_MS) {
          return res.status(400).json({ success: false, message: "Zaklad qaysi kun kassasidan qaytarilganini to'g'ri kiriting." });
        }
        expenseDate = d;
      }
      let category = await prisma.expenseCategory.findFirst({ where: { companyId: req.user.companyId, name: 'Zaklad qaytarildi' } });
      if (!category) category = await prisma.expenseCategory.create({ data: { companyId: req.user.companyId, name: 'Zaklad qaytarildi' } });
      refundData = {
        companyId: booking.companyId,
        branchId: booking.branchId,
        adminId: req.user.id,
        shiftId,
        categoryId: category.id,
        amount: refund,
        description: `Zaklad qaytarildi - ${booking.primaryGuest.firstName} ${booking.primaryGuest.lastName} (${booking.room?.roomNumber}-xona, bron #${booking.id}${source === 'other' ? ', boshqa kun kassasidan' : ''})`,
        paymentSource: method === 'cash' ? 'cash' : 'bank',
        expenseDate,
      };
      refundNote = `Zaklad ${refund.toLocaleString()} so'm qaytarildi (${method})`;
    }

    await prisma.$transaction(async (tx) => {
      if (refundData) await tx.expense.create({ data: refundData });
      await tx.booking.update({
        where: { id: bookingId },
        data: {
          status: 'cancelled',
          ...(refund > 0 ? { paidAmount: { decrement: refund } } : {}),
          ...(refundNote ? { notes: [booking.notes, refundNote].filter(Boolean).join(' | ').slice(0, 500) } : {}),
        },
      });
    });

    if (booking.status === 'active') {
      const remainingCount = await prisma.booking.count({
        where: { roomId: booking.roomId, status: 'active', id: { not: bookingId } }
      });

      const room = await prisma.room.findUnique({ where: { id: booking.roomId } });
      let newStatus = 'available';
      if (remainingCount > 0 && remainingCount < room.capacity) {
        newStatus = 'available'; // If partially occupied but not full, it's available
      } else if (remainingCount >= room.capacity) {
        newStatus = 'occupied';
      }

      await prisma.room.update({
        where: { id: booking.roomId },
        data: { status: newStatus }
      });
      const branchId = req.user.branchId || booking.branchId;
      req.io.to(`branch-${branchId}`).emit('booking-checked-out', { roomId: booking.roomId });
      req.io.to(`branch-${branchId}`).emit('room-status-changed', { roomId: booking.roomId, status: newStatus });
    }

    res.json({ success: true, message: refund > 0 ? "Bron bekor qilindi, zaklad qaytarildi" : "Bron bekor qilindi" });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: 'Server xatosi.' });
  }
});

// PUT /api/bookings/:id/reservation - Kutishdagi bronni tahrirlash (sana, xona, narx, mehmon ma'lumoti, izoh)
router.put('/:id/reservation', authenticate, authorize('admin', 'director', 'owner'), async (req, res) => {
  try {
    const bookingId = parseInt(req.params.id);
    const booking = await prisma.booking.findUnique({ where: { id: bookingId }, include: { room: true } });
    if (!ownsBooking(req.user, booking)) return res.status(404).json({ success: false, message: 'Bron topilmadi.' });
    if (booking.status !== 'reserved') {
      return res.status(400).json({ success: false, message: "Faqat kutishdagi bronni tahrirlash mumkin." });
    }

    const { roomId, checkIn, checkOutExpected, totalPrice, checkInTbd, notes, firstName, lastName, phone, passportNumber, force } = req.body;
    const data = {};

    let newIn = booking.checkIn;
    if (checkIn !== undefined && checkIn !== null && checkIn !== '') {
      newIn = new Date(checkIn);
      if (isNaN(newIn.getTime()) || newIn.getFullYear() < 2020) {
        return res.status(400).json({ success: false, message: "Kelish sanasi noto'g'ri." });
      }
    }
    const newOut = sanitizeCheckOutDate(newIn, checkOutExpected !== undefined && checkOutExpected !== '' ? checkOutExpected : booking.checkOutExpected);
    data.checkIn = newIn;
    data.checkOutExpected = newOut;

    if (totalPrice !== undefined && totalPrice !== '') {
      const price = parseFloat(totalPrice);
      if (!Number.isFinite(price) || price < 0) return res.status(400).json({ success: false, message: "Narx noto'g'ri." });
      data.totalPrice = price;
    }
    if (checkInTbd !== undefined) data.checkInTbd = !!checkInTbd;
    if (notes !== undefined) data.notes = typeof notes === 'string' ? notes.trim().slice(0, 500) || null : null;

    const targetRoomId = roomId ? parseInt(roomId) : booking.roomId;
    if (targetRoomId !== booking.roomId) {
      const room = await prisma.room.findUnique({ where: { id: targetRoomId } });
      if (!room || room.companyId !== booking.companyId || room.branchId !== booking.branchId) {
        return res.status(404).json({ success: false, message: 'Xona topilmadi.' });
      }
      if (room.status === 'maintenance') {
        return res.status(400).json({ success: false, message: "Tanlangan xona ta'mirlashda." });
      }
      data.roomId = targetRoomId;
    }

    // Tanlangan xona shu sanalarda band emasligini tekshirish (sig'im to'lsa ogohlantiradi)
    const willBeTbd = data.checkInTbd !== undefined ? data.checkInTbd : booking.checkInTbd;
    if (!force && !willBeTbd) {
      const room = await prisma.room.findUnique({ where: { id: targetRoomId } });
      const overlapping = await prisma.booking.count({
        where: {
          roomId: targetRoomId,
          id: { not: bookingId },
          status: { in: ['active', 'reserved'] },
          checkIn: { lt: newOut },
          checkOutExpected: { gt: newIn },
        },
      });
      if (overlapping >= (room.capacity || 1)) {
        return res.status(409).json({
          success: false,
          needsForce: true,
          message: `${room.roomNumber}-xona shu sanalarda band (${overlapping} ta bron). Baribir saqlansinmi?`,
        });
      }
    }

    const guestData = {};
    if (typeof firstName === 'string' && firstName.trim()) guestData.firstName = firstName.trim();
    if (typeof lastName === 'string' && lastName.trim()) guestData.lastName = lastName.trim();
    if (typeof phone === 'string') guestData.phone = phone.trim() || null;
    if (typeof passportNumber === 'string') guestData.passportNumber = passportNumber.trim() || null;

    const updated = await prisma.$transaction(async (tx) => {
      if (Object.keys(guestData).length) {
        // Mehmon yozuvi boshqa bronlar bilan umumiy bo'lsa, eski bronlardagi ism o'zgarib ketmasligi uchun yangi yozuv ochamiz
        const shared = await tx.booking.count({ where: { primaryGuestId: booking.primaryGuestId, id: { not: bookingId } } });
        if (shared > 0) {
          const g = await tx.guest.findUnique({ where: { id: booking.primaryGuestId } });
          const created = await tx.guest.create({
            data: {
              companyId: g.companyId,
              firstName: g.firstName,
              lastName: g.lastName,
              phone: g.phone,
              passportNumber: g.passportNumber,
              nationality: g.nationality,
              ...guestData,
            },
          });
          data.primaryGuestId = created.id;
        } else {
          await tx.guest.update({ where: { id: booking.primaryGuestId }, data: guestData });
        }
      }
      return tx.booking.update({ where: { id: bookingId }, data, include: { room: true, primaryGuest: true } });
    });

    res.json({ success: true, data: updated, message: "Bron yangilandi" });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: 'Server xatosi.' });
  }
});

// POST /api/bookings/:id/reservation-payment - Kutishdagi bronga zaklad qo'shish
router.post('/:id/reservation-payment', authenticate, authorize('admin', 'director', 'owner'), async (req, res) => {
  try {
    const bookingId = parseInt(req.params.id);
    const amount = parseFloat(req.body.amount);
    const method = PAY_METHODS.includes(req.body.method) ? req.body.method : 'cash';
    if (!Number.isFinite(amount) || amount <= 0) {
      return res.status(400).json({ success: false, message: "Summa noto'g'ri." });
    }
    const booking = await prisma.booking.findUnique({ where: { id: bookingId } });
    if (!ownsBooking(req.user, booking)) return res.status(404).json({ success: false, message: 'Bron topilmadi.' });
    if (booking.status !== 'reserved') {
      return res.status(400).json({ success: false, message: "Faqat kutishdagi bronga zaklad qo'shish mumkin." });
    }
    const shiftId = await activeShiftIdOf(req.user);
    if (!shiftId && req.user.role === 'admin') {
      return res.status(403).json({ success: false, message: 'Avval smena boshlang!' });
    }

    await prisma.$transaction(async (tx) => {
      await tx.payment.create({ data: { bookingId, amount, method, shiftId, type: 'advance' } });
      await tx.booking.update({ where: { id: bookingId }, data: { paidAmount: { increment: amount } } });
      if (shiftId) await tx.shift.update({ where: { id: shiftId }, data: { totalIncome: { increment: amount } } });
    });

    res.json({ success: true, message: "Zaklad qo'shildi" });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: 'Server xatosi.' });
  }
});

// PUT /api/bookings/:id/confirm-reservation
// Mehmon kelganda: body { arrivalAt } (ixtiyoriy). Qolish muddati (kunlar soni) saqlanadi, chiqish sanasi kelishga qarab suriladi.
router.put('/:id/confirm-reservation', authenticate, authorize('admin', 'director', 'owner'), async (req, res) => {
  try {
    const bookingId = parseInt(req.params.id);
    const booking = await prisma.booking.findUnique({ where: { id: bookingId } });

    if (!ownsBooking(req.user, booking) || booking.status !== 'reserved') {
      return res.status(404).json({ success: false, message: 'Kutishdagi bron topilmadi.' });
    }

    let arrival = new Date();
    if (req.body?.arrivalAt) {
      const a = new Date(req.body.arrivalAt);
      if (!isNaN(a.getTime()) && Math.abs(a.getTime() - Date.now()) < 3 * DAY_MS) arrival = a;
    }
    const oldIn = new Date(booking.checkIn);
    const oldOut = new Date(booking.checkOutExpected);
    const nights = Math.max(1, Math.round((startOfDayMs(oldOut) - startOfDayMs(oldIn)) / DAY_MS));
    const newOut = startOfDayMs(arrival) === startOfDayMs(oldIn)
      ? oldOut
      : new Date(startOfDayMs(arrival) + nights * DAY_MS + (oldOut.getTime() - startOfDayMs(oldOut)));

    await prisma.booking.update({
      where: { id: bookingId },
      data: { status: 'active', checkIn: arrival, checkOutExpected: newOut, checkInTbd: false }
    });

    // Xona holatini aniqlash (Hybrid)
    const room = await prisma.room.findUnique({ where: { id: booking.roomId } });
    const activeCount = await prisma.booking.count({
      where: { roomId: booking.roomId, status: 'active' }
    });

    const newStatus = (activeCount >= room.capacity) ? 'occupied' : 'available';

    await prisma.room.update({
      where: { id: booking.roomId },
      data: { status: newStatus }
    });

    const branchId = req.user.branchId || booking.branchId;
    req.io.to(`branch-${branchId}`).emit('booking-created', { roomId: booking.roomId, booking });
    req.io.to(`branch-${branchId}`).emit('room-status-changed', { roomId: booking.roomId, status: newStatus });

    res.json({ success: true, message: "Mehmon xonaga kiritildi!" });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: 'Server xatosi.' });
  }
});

// GET /api/bookings/:id
router.get('/:id', authenticate, async (req, res) => {
  try {
    const booking = await prisma.booking.findUnique({
      where: { id: parseInt(req.params.id), companyId: req.user.companyId },
      include: {
        room: true,
        primaryGuest: true,
        admin: { select: { name: true, username: true } },
        branch: { select: { name: true } },
        additionalGuests: { include: { guest: true } },
        shift: true,
        payments: { orderBy: { createdAt: 'desc' } }
      },
    });
    if (!booking) return res.status(404).json({ success: false, message: 'Bron topilmadi.' });
    res.json({ success: true, data: booking });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Server xatosi.' });
  }
});

// PUT /api/bookings/:id/extend - Extend stay
router.put('/:id/extend', authenticate, authorize('admin', 'director', 'owner'), async (req, res) => {
  try {
    const bookingId = parseInt(req.params.id);
    const { newCheckOutExpected, additionalPrice, additionalPayment, paymentMethod } = req.body;

    let currentShiftId = null;
    const activeShift = await prisma.shift.findFirst({ where: { adminId: req.user.id, status: 'active' } });
    if (activeShift) currentShiftId = activeShift.id;

    if (req.user.role === 'admin' && !currentShiftId) {
      return res.status(403).json({ success: false, message: 'Avval smena boshlang!' });
    }

    const booking = await prisma.booking.findUnique({
      where: { id: bookingId, companyId: req.user.companyId },
      include: { room: true },
    });
    if (!booking) return res.status(404).json({ success: false, message: 'Bron topilmadi.' });
    if (booking.status !== 'active') return res.status(400).json({ success: false, message: 'Faqat faol bronlarni uzaytirish mumkin.' });

    const extraPayment = parseFloat(additionalPayment || 0);
    const extraPrice = parseFloat(additionalPrice || 0);
    if (!Number.isFinite(extraPayment) || extraPayment < 0) {
      return res.status(400).json({ success: false, message: "To'lov summasi noto'g'ri" });
    }

    if (extraPayment > 0) {
      await prisma.payment.create({
        data: {
          bookingId,
          amount: extraPayment,
          method: paymentMethod || 'cash',
          shiftId: currentShiftId,
          description: "Muddatni uzaytirish to'lovi"
        }
      });

      if (currentShiftId) {
        await prisma.shift.update({
          where: { id: currentShiftId },
          data: { totalIncome: { increment: extraPayment } }
        });
      }
    }

    const updatedBooking = await prisma.booking.update({
      where: { id: bookingId },
      data: {
        checkOutExpected: new Date(newCheckOutExpected),
        totalPrice: { increment: extraPrice },
        paidAmount: { increment: extraPayment }
      },
    });

    req.io.to(`branch-${booking.branchId}`).emit('booking-extended', { bookingId, updatedBooking });

    res.json({ success: true, data: updatedBooking, message: 'Mehmon vaqti muvaffaqiyatli uzaytirildi!' });
  } catch (error) {
    console.error('Extend booking error:', error);
    res.status(500).json({ success: false, message: 'Server xatosi.' });
  }
});

module.exports = router;
